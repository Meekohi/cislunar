"""Deploy the reviewed static site via verified explicit FTPS.

Usage: python3 scripts/deploy-ftps.py backup|publish-apps|publish-index DEPLOYMENT_DIR
Passwords are prompted for, kept in memory, and never written to the deployment.
"""
import ftplib
import getpass
import os
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import ssl
import sys

HOST = 'ftps-host.example'
USER = 'ftps-user@example'
ENV_FILE = Path(__file__).resolve().parent.parent / '.env'


def hosting_password():
    """FTPS_PASSWORD from the environment or the git-ignored .env, else a prompt.

    The value is never printed or written anywhere by these scripts."""
    value = os.environ.get('FTPS_PASSWORD', '')
    if not value and ENV_FILE.exists():
        if ENV_FILE.stat().st_mode & 0o077:
            raise RuntimeError(f'{ENV_FILE} is readable by other users; run: chmod 600 {ENV_FILE}')
        for line in ENV_FILE.read_text().splitlines():
            key, sep, raw = line.strip().partition('=')
            if sep and key.strip() == 'FTPS_PASSWORD':
                value = raw.strip().strip('\'"')
    return value or getpass.getpass('Hosting password: ')


class SecureFTP(ftplib.FTP_TLS):
    # Reuse the authenticated TLS session on data connections where the server
    # requires it. Both the control and data connections verify the hostname.
    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(conn, server_hostname=self.host, session=self.sock.session)
        return conn, size


def sha(data):
    return hashlib.sha256(data).hexdigest()


def fetch(ftp, path):
    output = io.BytesIO()
    ftp.retrbinary('RETR ' + path, output.write)
    return output.getvalue()


def mkdirs(ftp, path):
    current = ''
    for part in PurePosixPath(path).parts:
        if part == '/':
            continue
        current += '/' + part
        try:
            ftp.mkd(current)
        except ftplib.error_perm as error:
            if not str(error).startswith('550'):
                raise
            ftp.cwd(current)  # Existing directory is OK; any other error fails.
            ftp.cwd('/')


def put_verified(ftp, path, data):
    ftp.storbinary('STOR ' + path, io.BytesIO(data))
    if sha(fetch(ftp, path)) != sha(data):
        raise RuntimeError('Read-back checksum mismatch: ' + path)


def main():
    operation, directory = sys.argv[1:]
    if operation not in ('backup', 'publish-apps', 'publish-index'):
        raise ValueError('Unknown operation')
    root = Path(directory).resolve()
    password = hosting_password()
    ftp = SecureFTP(context=ssl.create_default_context(), timeout=30)
    ftp.connect(HOST, 21)
    ftp.login(USER, password)
    del password
    ftp.prot_p()
    home = ftp.pwd().rstrip('/')
    web = home + '/public_html'
    try:
        original = fetch(ftp, web + '/index.html')
        manifest_path = root / 'deployment.json'
        if operation == 'backup':
            if manifest_path.exists():
                raise RuntimeError('This deployment already has a backup; do not overwrite it')
            if 'apps' in [PurePosixPath(p).name for p in ftp.nlst(web)]:
                raise RuntimeError('An apps directory already exists; review it before deploying')
            (root / 'backup').mkdir(parents=True)
            (root / 'backup/index.html').write_bytes(original)
            manifest = {'host': HOST, 'username': USER, 'webRoot': web,
                        'originalHomepageSha256': sha(original),
                        'remoteBackup': home + '/deployment_backups/cislunar/' + root.name + '/index.html',
                        'sourceCommit': '8bde35d1dedd81ec604815c5126fd38086a78bc8',
                        'status': 'backed-up-locally'}
            print('Backed up current homepage:', len(original), 'bytes; SHA-256', sha(original), flush=True)
        else:
            manifest = json.loads(manifest_path.read_text())
            if sha(original) != manifest['originalHomepageSha256']:
                raise RuntimeError('Live homepage changed since backup; refusing to overwrite it')
            if operation == 'publish-apps':
                if manifest['status'] != 'backed-up-locally':
                    raise RuntimeError('Unexpected deployment status')
                if 'apps' in [PurePosixPath(p).name for p in ftp.nlst(web)]:
                    raise RuntimeError('An apps directory now exists; refusing to overwrite it')
                mkdirs(ftp, str(PurePosixPath(manifest['remoteBackup']).parent))
                put_verified(ftp, manifest['remoteBackup'], original)
                print('Original homepage also backed up outside the public web root.', flush=True)
                stage = web + '/.cislunar-apps-upload-' + root.name
                files = sorted(p for p in (root / 'site/apps').rglob('*') if p.is_file())
                if not files or not (root / 'site/apps/index.html').is_file():
                    raise RuntimeError('Missing app export')
                hashes = {}
                for i, path in enumerate(files, 1):
                    relative = path.relative_to(root / 'site/apps').as_posix()
                    remote = stage + '/' + relative
                    mkdirs(ftp, str(PurePosixPath(remote).parent))
                    data = path.read_bytes()
                    put_verified(ftp, remote, data)
                    hashes['apps/' + relative] = sha(data)
                    print(f'Uploaded and verified {i}/{len(files)}: {relative}', flush=True)
                ftp.rename(stage, web + '/apps')
                manifest['filesSha256'] = hashes
                manifest['status'] = 'apps-published-homepage-unchanged'
                print('Apps published. Homepage unchanged until live verification passes.', flush=True)
            else:
                if manifest['status'] != 'apps-published-homepage-unchanged':
                    raise RuntimeError('Publish and verify apps before updating homepage')
                if sha(fetch(ftp, manifest['remoteBackup'])) != manifest['originalHomepageSha256']:
                    raise RuntimeError('Remote homepage backup verification failed')
                updated = (root / 'site/index.html').read_bytes()
                stage = web + '/.index-cislunar-' + root.name + '.html'
                put_verified(ftp, stage, updated)
                # Same-directory rename publishes the fully uploaded homepage.
                ftp.rename(stage, web + '/index.html')
                if sha(fetch(ftp, web + '/index.html')) != sha(updated):
                    raise RuntimeError('Published homepage verification failed')
                manifest['homepageSha256'] = sha(updated)
                manifest['status'] = 'published'
                print('Homepage published and read-back verified.', flush=True)
        manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    finally:
        ftp.quit()


if __name__ == '__main__':
    main()
