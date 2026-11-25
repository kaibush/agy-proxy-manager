#!/usr/bin/env python3
"""Report completed native AGY calls to magpie's supported local usage API.

Only counters, model, timestamps and stable session IDs leave the local transcript.
Original-HOME records are skipped to avoid recounting history magpie already scans.
"""
import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import urllib.request
from urllib.parse import urlparse


def calls(home):
    root = Path(home) / '.gemini/antigravity-cli/brain'
    if not root.exists():
        return
    for file in sorted(root.glob('*/.system_generated/logs/transcript_full.jsonl')):
        session = file.parents[2].name
        # A step may be rewritten; retain only its last complete JSON snapshot.
        steps = {}
        with file.open() as stream:
            for line in stream:
                if not line.endswith('\n'):
                    continue
                try:
                    step = json.loads(line)
                except ValueError:
                    continue
                index = step.get('step_index')
                if isinstance(index, int):
                    steps[index] = step
        for index, step in steps.items():
            if step.get('source') != 'MODEL':
                continue
            if not all(isinstance(step.get(k), int) and step[k] >= 0 for k in ('input_tokens', 'output_tokens')):
                continue
            if not any(step.get(k, 0) for k in ('input_tokens', 'output_tokens', 'cache_read_tokens')):
                continue
            yield session, index, step


def records(profiles_root, legacy_home):
    # Identity is the same session + step magpie uses for native calls.
    if not (Path(legacy_home) / '.gemini/antigravity-cli/brain').is_dir():
        raise RuntimeError('legacy AGY transcript directory is unavailable; refusing to risk duplicate history')
    legacy = {(session, index) for session, index, _ in calls(legacy_home)}
    result = []
    skipped = 0
    for home in sorted(Path(profiles_root).iterdir()):
        if not home.is_dir() or not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,31}', home.name):
            continue
        for session, index, step in calls(home):
            if (session, index) in legacy:
                skipped += 1
                continue
            if step.get('status') != 'DONE':
                continue
            when = step.get('created_at', '')
            try:
                timestamp = dt.datetime.fromisoformat(when.replace('Z', '+00:00'))
                if timestamp.tzinfo is None:
                    continue
            except (ValueError, TypeError):
                continue
            identity = f'{home.name}:{session}:{index}'
            record = {
                'rid': 'agy-profile-v1-' + hashlib.sha256(identity.encode()).hexdigest(),
                'agent': home.name, 'provider': 'antigravity',
                'session': session, 'model': step.get('model') or 'agy',
                't': timestamp.isoformat(), 'status': 200,
                'in': step['input_tokens'], 'out': step['output_tokens'],
            }
            for key, source in [('cache_read', 'cache_read_tokens'), ('cache_write', 'cache_write_tokens'), ('reasoning', 'thinking_tokens')]:
                value = step.get(source)
                if isinstance(value, int) and value >= 0:
                    record[key] = value
            result.append(record)
    return result, skipped


def save(path, data):
    fd, temp = tempfile.mkstemp(prefix='.usage-', dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(data, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profiles-root', default='/var/lib/agy-profiles')
    parser.add_argument('--legacy-home', default='/root')
    parser.add_argument('--magpie-url', default='http://127.0.0.1:3425')
    parser.add_argument('--state', default='/var/lib/agy-magpie-usage/state.json')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    parsed = urlparse(args.magpie_url)
    if parsed.scheme != 'http' or parsed.hostname not in ('127.0.0.1', 'localhost', '::1') or parsed.username or parsed.password:
        parser.error('magpie URL must be a local HTTP endpoint')
    os.umask(0o077)
    state = Path(args.state)
    state.parent.mkdir(parents=True, exist_ok=True)
    with state.with_suffix('.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        old = json.loads(state.read_text()) if state.exists() else {'sent': []}
        sent = set(old['sent'])
        data, skipped = records(args.profiles_root, args.legacy_home)
        pending = [r for r in data if r['rid'] not in sent]
        summary = {'legacy_skipped': skipped, 'pending': len(pending), 'profiles': {}}
        for row in pending:
            summary['profiles'][row['agent']] = summary['profiles'].get(row['agent'], 0) + 1
        if args.dry_run:
            print(json.dumps(summary, ensure_ascii=False))
            return
        accepted = duplicates = 0
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for offset in range(0, len(pending), 500):
            batch = pending[offset:offset + 500]
            req = urllib.request.Request(args.magpie_url.rstrip('/') + '/v1/magpie/usage/requests', data=json.dumps(batch).encode(), headers={'Content-Type': 'application/json'})
            with opener.open(req, timeout=30) as response:
                reply = json.load(response)
            outcomes = {r['rid']: r['status'] for r in reply['records']}
            if any(outcomes.get(r['rid']) not in ('accepted', 'skipped') for r in batch):
                raise RuntimeError('magpie did not acknowledge every record; state not advanced')
            sent.update(r['rid'] for r in batch)
            accepted += reply['accepted']
            duplicates += reply['skipped']
            save(state, {'sent': sorted(sent), 'updated_at': dt.datetime.now(dt.timezone.utc).isoformat()})
        print(json.dumps({**summary, 'accepted': accepted, 'duplicate_reports': duplicates}, ensure_ascii=False))


if __name__ == '__main__':
    main()
