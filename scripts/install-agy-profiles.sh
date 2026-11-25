#!/usr/bin/env bash
# Requires Python 3; rerunning updates managed launchers without replacing account data.
set -euo pipefail
exec python3 - "$@" <<'PY'
import argparse, os, pathlib, re, shlex, shutil, sys
p = argparse.ArgumentParser(description='Install native AGY profile launchers (run as the intended OS user).')
p.add_argument('--profiles', default='agy1:7901,agy2:7902,agy3:7903')
p.add_argument('--root', default='/var/lib/agy-profiles')
p.add_argument('--bin-dir', default='/usr/local/bin')
p.add_argument('--host-home', default=str(pathlib.Path.home()))
p.add_argument('--agy', default=shutil.which('agy'))
p.add_argument('--seed-login', help='Copy only the existing OAuth token to this profile, once')
p.add_argument('--no-links', action='store_true')
a = p.parse_args()
if not a.agy or not os.access(a.agy, os.X_OK): p.error('install agy first, or specify --agy')
root, bindir, host = (pathlib.Path(x).expanduser().resolve() for x in (a.root,a.bin_dir,a.host_home))
agy = str(pathlib.Path(a.agy).absolute())
rows, names, ports = [], set(), set()
for item in a.profiles.split(','):
    try: name, port = item.split(':'); port = int(port)
    except ValueError: p.error('profiles must be name:port,name:port')
    if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]{0,31}', name) or name in ('agy','agy-profiles') or name in names: p.error('invalid or duplicate profile name')
    if not 1 <= port <= 65535 or port in ports: p.error('invalid or duplicate port')
    names.add(name); ports.add(port); rows.append((name,port))
if a.seed_login and a.seed_login not in names: p.error('--seed-login must name an installed profile')
marker = '# Managed by install-agy-profiles.sh'
for name in [*names, 'agy-profiles']:
    target = bindir/name
    if target.is_symlink() or (target.exists() and marker not in target.read_text(errors='replace')): p.error(f'refusing to overwrite unmanaged command: {target}')
for name, _ in rows:
    home = root/name
    if home.is_symlink() or home == host: p.error('profile home must be independent of host home')
if a.seed_login and not (host/'.gemini/antigravity-cli/antigravity-oauth-token').is_file(): p.error('existing OAuth token not found')
os.umask(0o077)
root.mkdir(parents=True,exist_ok=True); bindir.mkdir(parents=True,exist_ok=True)
q = shlex.quote
for name,port in rows:
    home = root/name
    home.mkdir(mode=0o700,exist_ok=True); home.chmod(0o700)
    state = home/'.gemini/antigravity-cli'; state.mkdir(parents=True,exist_ok=True)
    if not a.no_links:
        for rel in ('.gitconfig','.ssh','.docker','.config/git','.config/gh'):
            src,dst = host/rel,home/rel
            if src.exists() and not dst.exists() and not dst.is_symlink():
                dst.parent.mkdir(parents=True,exist_ok=True); dst.symlink_to(src)
    if name == a.seed_login:
        token = state/'antigravity-oauth-token'
        if not token.exists():
            with token.open('xb') as out: out.write((host/'.gemini/antigravity-cli/antigravity-oauth-token').read_bytes())
            token.chmod(0o600)
    env = {'HOME':str(home),'XDG_CONFIG_HOME':str(home/'.config'),'XDG_DATA_HOME':str(home/'.local/share'),'XDG_CACHE_HOME':str(home/'.cache'),'XDG_STATE_HOME':str(home/'.local/state'),
           'HTTP_PROXY':f'http://127.0.0.1:{port}','HTTPS_PROXY':f'http://127.0.0.1:{port}','ALL_PROXY':f'socks5h://127.0.0.1:{port}','NO_PROXY':'127.0.0.1,localhost,::1'}
    for key in ('HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY'): env[key.lower()] = env[key]
    # Preserve user toolchain locations whose defaults otherwise follow the new HOME.
    for key,rel in (('CARGO_HOME','.cargo'),('RUSTUP_HOME','.rustup'),('GOPATH','go')):
        if (host/rel).exists(): env[key] = os.environ.get(key,str(host/rel))
    text = '#!/bin/sh\n'+marker+'\n'+''.join(f'export {k}={q(v)}\n' for k,v in env.items())+f'exec {q(agy)} "$@"\n'
    target=bindir/name; target.write_text(text); target.chmod(0o755)
    print(f'{name}: HOME={home} proxy=127.0.0.1:{port}')
status = '''#!/usr/bin/env python3
# Managed by install-agy-profiles.sh
import pathlib, socket, sys
if len(sys.argv)>1 and sys.argv[1]!='status': sys.exit('Usage: agy-profiles status')
for name, port in ROWS:
    token=pathlib.Path(ROOT)/name/'.gemini/antigravity-cli/antigravity-oauth-token'
    try:
        with socket.create_connection(('127.0.0.1',port),timeout=1): pass
        state='listening'
    except OSError: state='offline'
    print(f"{name}: 127.0.0.1:{port} {state}; token={'present (not validated)' if token.exists() else 'login needed'}")
'''.replace('ROWS',repr(rows)).replace('ROOT',repr(str(root)))
target=bindir/'agy-profiles'; target.write_text(status); target.chmod(0o755)
PY
