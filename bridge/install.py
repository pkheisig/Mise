"""Install the private Mac refresh job after the owner has paired Chrome."""
from pathlib import Path
import os, plistlib, subprocess, sys, shutil
home=Path.home()
source=Path(__file__).resolve().parent.parent
dest=home/'.local/share/mise'
label='com.pkheisig.mise-ah'
agent=home/'Library/LaunchAgents'/(label+'.plist')
domain='gui/'+str(os.getuid())
if not (home/'.config/mise/kitchen.sha256').is_file():raise SystemExit('Pair this Chrome kitchen first.')
if agent.exists():raise SystemExit('Job already installed')
for name in ['bridge/ah_import.py','bridge/sync_ah.py','bridge/verify_ah.py','public/products.json','public/alternatives.json']:
    target=dest/name
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(source/name,target)
job={'Label':label,'ProgramArguments':[sys.executable,'-B',str(dest/'bridge/sync_ah.py')],
    'WorkingDirectory':str(dest),'StartCalendarInterval':{'Hour':7,'Minute':15},
    'EnvironmentVariables':{'PATH':str(home/'.local/bin')+':/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'},
    'ProcessType':'Background'}
agent.parent.mkdir(exist_ok=True,parents=True)
with agent.open('xb') as f:plistlib.dump(job,f)
subprocess.run(['launchctl','bootstrap',domain,str(agent)],check=True)
