import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('bridge', Path(__file__).with_name('sync-agy-magpie-usage.py'))
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)

class BridgeTest(unittest.TestCase):
    def test_profile_identity_and_migration_dedup(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            def write(home, session, index=1, status='DONE'):
                file = home/'.gemini/antigravity-cli/brain'/session/'.system_generated/logs/transcript_full.jsonl'
                file.parent.mkdir(parents=True, exist_ok=True)
                row = dict(step_index=index, source='MODEL', status=status, created_at='2026-11-25T08:00:00Z', input_tokens=100, output_tokens=20, cache_read_tokens=40, model='gemini-4-neon', content='PRIVATE PROMPT', thinking='PRIVATE THOUGHT')
                file.write_text(json.dumps(row)+'\n')
                return file
            legacy = root/'legacy'
            profiles = root/'profiles'
            write(legacy,'old')
            write(profiles/'agy1','old')
            write(profiles/'agy1','continued',2)
            write(profiles/'agy2','second-account')
            write(profiles/'agy3','third-account')
            write(profiles/'agy3','in-flight',status='RUNNING')
            rows, skipped = bridge.records(profiles,legacy)
            self.assertEqual(skipped,1)
            self.assertEqual([r['agent'] for r in rows],['agy1','agy2','agy3'])
            self.assertEqual({r['session'] for r in rows},{'continued','second-account','third-account'})
            self.assertEqual(len({r['rid'] for r in rows}),3)
            self.assertNotIn('PRIVATE',json.dumps(rows))
            self.assertEqual(rows,bridge.records(profiles,legacy)[0])
            self.assertEqual(rows[0]['in'],100)
            self.assertEqual(rows[0]['cache_read'],40)
            self.assertNotIn('cost',rows[0])
            # A file can repeat a step; the final snapshot wins, not two calls.
            file=write(profiles/'agy2','second-account')
            with file.open('a') as out:out.write(file.read_text())
            self.assertEqual(len(bridge.records(profiles,legacy)[0]),3)
    def test_missing_legacy_refuses_backfill(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(RuntimeError):
                bridge.records(Path(temp), Path(temp)/'missing')

    def test_atomic_private_state(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'state.json'
            bridge.save(path,{'sent':['one']})
            self.assertEqual(json.loads(path.read_text()),{'sent':['one']})
            self.assertEqual(path.stat().st_mode & 0o777,0o600)

if __name__ == '__main__':unittest.main()
