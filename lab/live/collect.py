"""Build an auditable matrix from the project's synthetic fixture runs only."""
import json
import sys
from pathlib import Path
from datetime import datetime
from itertools import product

source,runid=Path(sys.argv[1]),sys.argv[2]
assert runid.isdecimal()
out=Path(__file__).parent
rows=[]
for client,runner in product(['codex','claude','sdk'],['windows','macos','ubuntu']):
    path=source/f'{client}-{runner}-latest'/'report.json'
    if not path.exists():
        rows.append(dict(client=client,runner=runner,outcome='missing-artifact'))
        continue
    artifact=json.loads(path.read_text())
    row,=artifact['runs']
    assert row['client']==client and artifact['planned']==8
    assert artifact['os']==dict(windows='Windows',macos='Darwin',ubuntu='Linux')[runner]
    assert datetime.fromisoformat(artifact['utc']).tzinfo
    checks=row['checks']
    completed=[item['case'] for item in checks if item['passed'] is True]
    ok=(completed==list(range(1,9)) and row['calls']==8 and not row['error']
        and row['pages']==2 and row['tools']==8 and row['visible']==8)
    rows.append(dict(client=client,runner=runner,outcome='pass' if ok else 'failure',passed=len(completed),evidence=artifact))
result={'run':runid,'target':'https://mcpservertest.com/mcp','rows':rows}
with (out/(runid+'.json')).open('x') as f:
    json.dump(result,f,indent=2)
    f.write('\n')
print(runid,sum(r['outcome']=='pass' for r in rows),'jobs,',sum(r.get('passed',0) for r in rows),'passed checks')
