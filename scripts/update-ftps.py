"""Back up and apply a reviewed, explicit file update over verified FTPS.

Usage: python3 scripts/update-ftps.py backup|publish DEPLOYMENT_DIR
The reviewed plan.json lists upload and remove paths relative to the web root.
"""
import getpass
import importlib.util
import json
from pathlib import Path, PurePosixPath
import ssl
import sys
import ftplib

spec = importlib.util.spec_from_file_location('initial_deploy', Path(__file__).with_name('deploy-ftps.py'))
helpers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)


def maybe_fetch(ftp, path):
    try:
        return helpers.fetch(ftp, path)
    except ftplib.error_perm as error:
        if str(error).startswith('550'):
            return None
        raise


def main():
    operation, directory = sys.argv[1:]
    if operation not in ('backup', 'publish'):
        raise ValueError('Unknown operation')
    root = Path(directory).resolve()
    password = helpers.hosting_password()
    ftp = helpers.SecureFTP(context=ssl.create_default_context(), timeout=30)
    ftp.connect(helpers.setting('FTPS_HOST'), 21)
    ftp.login(helpers.setting('FTPS_USER'), password)
    del password
    ftp.prot_p()
    home = ftp.pwd().rstrip('/')
    web = home + '/' + helpers.setting('FTPS_WEB_DIR')
    remote_backup = home + '/deployment_backups/cislunar/' + root.name
    manifest_path = root / 'update.json'
    try:
        if operation == 'backup':
            if manifest_path.exists():
                raise RuntimeError('Backup already exists')
            paths = ['index.html', 'apps/index.html', 'apps/cislunar/index.html',
                     'apps/cislunar/live/index.html', 'apps/cislunar/catalog/index.html',
                     'apps/.htaccess', 'apps/README.md']
            manifest = {'status': 'backed-up-locally', 'remoteBackup': remote_backup, 'before': {}}
            for path in paths:
                data = maybe_fetch(ftp, web + '/' + path)
                manifest['before'][path] = None if data is None else helpers.sha(data)
                if data is not None:
                    dest = root / 'backup' / path
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(data)
                print('Saved baseline:', path, flush=True)
        else:
            manifest = json.loads(manifest_path.read_text())
            plan = json.loads((root / 'plan.json').read_text())
            if manifest['status'] != 'backed-up-locally':
                raise RuntimeError('Unexpected update status')
            # No globs, recursive deletion, or paths outside the reviewed app area.
            paths = list(dict.fromkeys(plan['upload'] + plan['remove']))
            for path in paths:
                if '..' in PurePosixPath(path).parts or path.startswith('/') or not (path == 'index.html' or path.startswith('apps/')):
                    raise ValueError('Unexpected update path: ' + path)
                data = maybe_fetch(ftp, web + '/' + path)
                digest = None if data is None else helpers.sha(data)
                if path in manifest['before'] and digest != manifest['before'][path]:
                    raise RuntimeError('File changed since backup: ' + path)
                manifest['before'][path] = digest
                if data is not None:
                    dest = root / 'backup' / path
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(data)
                    backup_path = remote_backup + '/' + path
                    helpers.mkdirs(ftp, str(PurePosixPath(backup_path).parent))
                    helpers.put_verified(ftp, backup_path, data)
            manifest['status'] = 'backed-up-on-server'
            manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
            manifest['after'] = {}
            for path in plan['upload']:
                data = (root / 'site' / path).read_bytes()
                remote = web + '/' + path
                helpers.mkdirs(ftp, str(PurePosixPath(remote).parent))
                temporary = remote + '.upload-' + root.name
                helpers.put_verified(ftp, temporary, data)
                ftp.rename(temporary, remote)
                manifest['after'][path] = helpers.sha(data)
                print('Published and verified:', path, flush=True)
            for path in plan['remove']:
                if manifest['before'][path] is not None:
                    ftp.delete(web + '/' + path)
                    print('Removed after backup:', path, flush=True)
            manifest['status'] = 'published'
        manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    finally:
        ftp.quit()


if __name__ == '__main__':
    main()
