"""Exercise launchers without invoking AGY or touching real credentials."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

installer = Path(__file__).with_name('install-agy-profiles.sh').resolve()
with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    host = base/'host home'
    state = host/'.gemini/antigravity-cli'
    state.mkdir(parents=True)
    (state/'antigravity-oauth-token').write_text('fixture')
    (state/'antigravity-cli-daemon.pid').write_text('12345')
    (host/'.gitconfig').write_text('[user]\nname = Fixture\n')
    fake = base/'fake agy'
    fake.write_text('#!/usr/bin/env python3\nimport json,os,sys\nprint(json.dumps(dict(home=os.environ["HOME"],proxy=os.environ["HTTPS_PROXY"],path=os.environ["PATH"],cwd=os.getcwd(),args=sys.argv[1:])))\n')
    fake.chmod(0o755)
    root, bins = base/'profiles', base/'bin'
    args = [str(installer),'--root',str(root),'--bin-dir',str(bins),'--host-home',str(host),'--agy',str(fake),'--seed-login','agy1']
    subprocess.run(args,check=True,capture_output=True)
    result=json.loads(subprocess.check_output([str(bins/'agy1'),'hello world','$literal'],cwd=base))
    assert result == dict(home=str(root/'agy1'),proxy='http://127.0.0.1:7901',path=os.environ['PATH'],cwd=str(base),args=['hello world','$literal'])
    token=root/'agy1/.gemini/antigravity-cli/antigravity-oauth-token'
    assert token.read_text()=='fixture' and token.stat().st_mode & 0o777 == 0o600
    assert not (token.parent/'antigravity-cli-daemon.pid').exists()
    assert not (root/'agy2/.gemini/antigravity-cli/antigravity-oauth-token').exists()
    assert (root/'agy1/.gitconfig').is_symlink()
    token.write_text('refreshed')
    subprocess.run(args,check=True,capture_output=True)
    assert token.read_text()=='refreshed'
    assert subprocess.run(args+['--profiles','agy1:7901,agy2:7901'],capture_output=True).returncode
    print('Profile isolation, argument/PATH/cwd preservation, credential permissions and idempotence: PASS')
