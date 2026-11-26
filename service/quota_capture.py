# Embedded helper. stdout is reserved for the sanitized result.
import json, os, pty, select, shlex, signal, subprocess, sys, tempfile, time

def capture(executable, timeout=25, refresh_delay=5):
    with tempfile.TemporaryDirectory(prefix='agy-quota-') as td:
        output = os.path.join(td, 'status.jsonl')
        helper = os.path.join(td, 'capture.sh')
        with open(helper, 'w') as f:
            f.write('#!/bin/sh\ncat >> ' + shlex.quote(output) + "\nprintf '\\n' >> " + shlex.quote(output) + '\n')
        os.chmod(helper, 0o700)
        master, slave = pty.openpty()
        proc = None
        latest = None
        sent = None
        post = False
        offset = 0
        pending = b''
        deadline = time.monotonic() + timeout
        try:
            proc = subprocess.Popen([executable, '--settings', json.dumps({'statusLine': {'type': 'command', 'command': helper}})], stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
            os.close(slave)
            slave = None
            while time.monotonic() < deadline:
                if select.select([master], [], [], 0.1)[0]:
                    try:
                        os.read(master, 65536)
                    except OSError:
                        break
                if os.path.exists(output):
                    with open(output, 'rb') as f:
                        f.seek(offset)
                        chunk = f.read(1048576)
                        offset += len(chunk)
                        if offset > 4 * 1024 * 1024:
                            raise RuntimeError("额度状态输出过大")
                    pending += chunk
                    while b'\n' in pending:
                        line, pending = pending.split(b'\n', 1)
                        try:
                            d = json.loads(line)
                        except (ValueError, UnicodeError):
                            continue
                        if isinstance(d.get('quota'), dict) and d['quota']:
                            latest = d
                            if sent is not None:
                                post = True
                if latest and sent is None:
                    os.write(master, b'/usage\r')
                    sent = time.monotonic()
                # A later callback is observable, but is not proof of backend success.
                if post and time.monotonic() - sent >= refresh_delay:
                    os.write(master, b'\x1b')
                    time.sleep(.15)
                    os.write(master, b'\x04\x04')
                    break
                if proc.poll() is not None:
                    break
            if not post:
                raise RuntimeError('刷新后未收到额度状态，请检查登录、代理或稍后重试')
            return {k: latest[k] for k in ('quota', 'plan_tier', 'email') if k in latest}
        finally:
            if proc is not None:
                try:
                    os.killpg(proc.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    pass
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                proc.wait()
            os.close(master)
            if slave is not None:
                os.close(slave)

if __name__ == '__main__':
    try:
        print(json.dumps(capture(sys.argv[1])))
    except Exception:
        print('额度查询失败或超时，未返回缓存数据', file=sys.stderr)
        sys.exit(1)
