"""Install the local MCP client and the separate, limited AH transfer processor."""
from pathlib import Path
import os,plistlib,sys,subprocess,shutil
home=Path.home()
here=Path(__file__).resolve().parent
dest=home/'.local/share/mise/bridge'
dest.mkdir(exist_ok=True,parents=True)
for name in ['client.py','cart.py','connect.py','sync_ah.py','ah_import.py','verify_ah.py']:
    shutil.copyfile(here/name,dest/name)
if not (home/'.config/mise/bridge.token').exists():raise SystemExit('Pair first')
label='com.pkheisig.mise-cart'
path=home/'Library/LaunchAgents'/(label+'.plist')
job={'Label':label,'ProgramArguments':[sys.executable,'-B',str(dest/'client.py'),'--claim'],
     'StartInterval':30,'ProcessType':'Background','WorkingDirectory':str(dest)}
if not path.exists():
    with path.open('xb') as f:plistlib.dump(job,f)
    subprocess.run(['launchctl','bootstrap','gui/'+str(os.getuid()),str(path)],check=True)
