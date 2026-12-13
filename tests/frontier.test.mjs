import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../site/assets/frontier.js',import.meta.url),'utf8');
const ledger=JSON.parse(await readFile(new URL('../site/data/lean4human.v1.json',import.meta.url),'utf8'));
const sandbox={};
sandbox.globalThis=sandbox;
vm.runInNewContext(source,sandbox);
const api=sandbox.Lean4HumanFrontier;
const plain=value=>JSON.parse(JSON.stringify(value));
const person=(works,extra={})=>api.form({id:works,works,disproved:0,galaxies:[[0,works]],...extra});

test('the survey scans the same sample ids, galaxy transform and published edges as the reader',()=>{
  const stars=[[0,0,0,2],[150,0,0,2],[180,0,0,2],[0,0,0,4]];
  const edges=[[0,2,0],[2,1,0],[0,3,1]];
  const scan=api.surveySweep({stars,edges},[2,0,0],1,(x,y,z,cid)=>[x+cid,y,z]);
  assert.deepEqual(plain(scan.nodes.map(n=>n.id)),[0,1,2]);
  for(const n of scan.nodes) {
    const [x,y,z,cid]=stars[n.id];
    assert.deepEqual(plain(n.xyz),[x/1000+cid,y/1000,z/1000]);
  }
  assert.deepEqual(plain(scan.edges.map(e=>[e.a.id,e.b.id])),[[0,2],[2,1]]);
});

test('ship scan expands in space and only reveals published local edges between atlas nodes',()=>{
  const nodes=[1,2,3,4,7].flatMap(x=>[x*1000,0,0,0,0]);
  const scan=api.surveySweep({nodes,edges:[2,1,0,1,0,3,3,4]},[0,0,0],4,(...p)=>p);
  assert.deepEqual(plain(scan.nodes.map(n=>[n.id,n.degree])),[[0,1],[1,2],[2,1]]);
  assert.deepEqual(plain(scan.edges.map(e=>[e.a.id,e.b.id,e.distance])),[[0,1,2],[2,1,3]]);
});

test('Ship selects shared stars by ledger index, even after the ledger is reordered',async()=>{
  const nebula=JSON.parse(await readFile(new URL('../site/data/truth-nebula.v1.json',import.meta.url),'utf8'));
  const stars=api.stars(ledger,nebula.clusters,nebula.stars);
  const byId=new Map(ledger.problems.map(([id],index)=>[id,stars[index]]));
  const reversed={problems:[...ledger.problems].reverse()};
  const reordered=api.stars(reversed,nebula.clusters,nebula.stars);
  for(const {id,index,cid,status} of api.surveyRoute(reversed)){
    const point=reordered[index];
    assert.equal(reversed.problems[index][0],id);
    assert.equal(point[3],cid);
    assert.equal(point[4],status);
    assert.deepEqual(point.slice(0,3),byId.get(id).slice(0,3));
  }
});

test('without complete topic pairs Ship groups the shared patrol by field',()=>{
  const first=api.surveyRoute(ledger)[0];
  const other=ledger.problems.find(p=>!p[1]&&p[2]!==first.cid);
  const partial={problems:[other,ledger.problems[first.index]]};
  const route=api.surveyRoute(partial);
  assert.deepEqual(route,api.patrol(partial).sort((a,b)=>a.cid-b.cid));
  assert.deepEqual(plain(route.map(p=>p.index).sort()),[0,1]);
});

test('ship research pairs keep the field and use the current ledger verdict and star index',()=>{
  const route=api.surveyRoute(ledger);
  assert.ok(route.length && route.length%2===0);
  for(let i=0;i<route.length;i+=2){
    const [a,b]=route.slice(i,i+2);
    assert.equal(a.part,1);
    assert.equal(b.part,2);
    assert.equal(a.theme,b.theme);
    assert.ok(a.stop.every(Boolean) && b.stop.every(Boolean));
    assert.notEqual(a.stop[0],b.stop[0]);
    assert.equal(a.cid,b.cid);
    assert.ok(a.status && a.at);
    for(const p of [a,b]){
      assert.equal(p.id,ledger.problems[p.index][0]);
      assert.equal(p.status,ledger.problems[p.index][1]);
      assert.equal(p.who,ledger.problems[p.index][4]);
    }
  }
  const changed=plain(ledger);
  changed.problems[route[1].index][1]=2;
  changed.problems.reverse();
  const reordered=api.surveyRoute(changed);
  assert.equal(reordered[1].status,2);
  assert.deepEqual(plain(reordered.map(p=>p.id)),plain(route.map(p=>p.id)));
  for(const p of reordered) assert.equal(changed.problems[p.index][0],p.id);
  assert.deepEqual(plain(api.surveyRoute({problems:[]})),[]);
});

test('each order of magnitude of first solutions has its own family of forms',()=>{
  assert.deepEqual([1,9,10,99,100,999,1000,25000].map(n=>person(n).kind),
    ['mobius','mobius','plane','plane','klein','klein','hopf','hopf']);
  assert.deepEqual([1,3,4,6,7,9].map(n=>person(n).twists),[1,1,3,3,5,5]);
  assert.deepEqual([1,5,30,999,1453].map(n=>person(n).lead),[1,5,3,9,1]);
  assert.ok(person(99).within>person(10).within);
});

test('every form draws inside the unit ball with one bead per leading digit',()=>{
  for(const works of [1,2,5,8,10,47,99,100,640,999,1453,7000]){
    const shape=person(works,{disproved:Math.floor(works/3),galaxies:[[0,works-Math.floor(works/4)],[3,Math.floor(works/4)]].filter(g=>g[1])});
    for(const detail of [1,0.4]){
      const figure=api.figure(shape,detail);
      assert.equal(figure.beads.length,shape.lead);
      let reach=0;
      for(const line of figure.lines)for(const point of line.points){
        assert.ok(point.every(Number.isFinite),`finite points at ${works}`);
        reach=Math.max(reach,Math.hypot(...point));
      }
      assert.ok(reach>0.98&&reach<1.0001,`reach ${reach} at ${works}`);
      const galaxies=new Set(figure.lines.filter(line=>line.galaxy>=0).map(line=>line.galaxy));
      assert.equal(galaxies.size,shape.shares.length,`every galaxy has a line at ${works}`);
    }
  }
  const proved=api.figure(person(5),1).lines.filter(line=>line.dashed).length;
  const refuted=api.figure(person(5,{disproved:5}),1).lines.filter(line=>line.dashed).length;
  assert.equal(proved,0);
  assert.ok(refuted>0);
});

test('profiles read verdicts, galaxies and inscription order from the ledger',()=>{
  const people=api.profiles(ledger);
  assert.equal(people.length,ledger.discoverers.length);
  for(const who of people){
    assert.equal(who.proved+who.disproved,who.solved.length);
    assert.equal(who.galaxies.reduce((sum,[,n])=>sum+n,0),who.solved.length);
    const times=who.solved.map(index=>ledger.problems[index][5]);
    assert.deepEqual(plain(times),plain(times).sort());
    assert.ok(who.solved.every(index=>ledger.problems[index][4]===who.order-1));
  }
});

test('ledger propositions take their places inside each galaxy, lit ones round its hubs',async()=>{
  const nebula=JSON.parse(await readFile(new URL('../site/data/truth-nebula.v1.json',import.meta.url),'utf8'));
  const placed=api.stars(ledger,nebula.clusters,nebula.stars);
  assert.equal(placed.length,ledger.problems.length);
  const tiers=[0,0],count=[0,0];
  for(const cluster of nebula.clusters.filter(c=>c.name!=='Other')){
    const centre=cluster.center.map(v=>v/1000);
    const flat=p=>Math.hypot(p[0]-centre[0],p[2]-centre[2]);
    const own=nebula.stars.filter(s=>s[3]===cluster.id);
    const reach=Math.max(...own.map(s=>flat(s.map(v=>v/1000))));
    const mine=placed.filter(p=>p&&p[3]===cluster.id);
    const lit=mine.filter(p=>p[4]>0),open=mine.filter(p=>p[4]===0);
    assert.ok(lit.every(p=>flat(p)<=reach+0.05),`lit propositions stay inside galaxy ${cluster.id}`);
    const mean=list=>list.reduce((sum,p)=>sum+flat(p),0)/Math.max(1,list.length);
    if(lit.length&&open.length)assert.ok(mean(open)>mean(lit),`open propositions lie further out in galaxy ${cluster.id}`);
    // Nearest module of each proposition: lit ones sit by modules of a higher dependency tier.
    for(const [slot,list] of [[0,lit],[1,open]])for(const p of list){
      let best=null,bestD=Infinity;
      for(const s of own){const d=(s[0]/1000-p[0])**2+(s[2]/1000-p[2])**2;if(d<bestD){bestD=d;best=s;}}
      tiers[slot]+=best[6];count[slot]++;
    }
  }
  assert.ok(tiers[0]/count[0]>tiers[1]/count[1]);
  // Without the module list the propositions still fill a loose disc.
  assert.equal(api.stars(ledger,nebula.clusters).filter(Boolean).length,placed.filter(Boolean).length);
});

test('a constellation is one tree, each proposition tied to an earlier one',()=>{
  const positions=[[0,0,0,1],[1,0,0,1],null,[0.1,0,0,2],[0.9,0.1,0,1],[0.12,0,0,2]];
  const edges=plain(api.constellation(positions));
  assert.equal(edges.length,4);
  for(const [from,to] of edges)assert.ok(from<to&&positions[from]&&positions[to]);
  assert.deepEqual(edges,[[0,1],[0,3],[1,4],[3,5]]);
});

test('the mothership is a honeycomb with a cell for every docked discoverer and a frame for the next',()=>{
  const first=api.vessel(1,1),seven=api.vessel(7,7),large=api.vessel(40,40);
  assert.deepEqual([first.cells,seven.cells,large.cells],[1,7,40]);
  // Before the first craft docks there is only the frame it will fill, at the centre.
  const empty=api.vessel(3,0);
  assert.equal(empty.cells,0);
  assert.equal(empty.parts.violet.length+empty.berths.length+empty.light.length,0);
  assert.ok(empty.parts.cyan.length>0&&empty.dock.every(x=>x===0)&&empty.lamp.every(x=>x===0));
  // A lone cell shows six lit ports; cells in the honeycomb share faces, so it shows fewer for each.
  assert.equal(first.berths.length,6);
  assert.ok(seven.berths.length>first.berths.length&&seven.berths.length<7*6);
  assert.ok(large.parts.cyan.length>seven.parts.cyan.length);
  // Seven cells are the first one ringed by six; the eighth place is ahead of them on the heading.
  const near=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<1e-9);
  assert.ok(seven.dock[0]>seven.lamp[0]&&near(seven.dock.slice(1),[0,0]));
  assert.ok(near(api.vessel(7,6).dock.map(x=>-x),api.vessel(7,5).dock));
  for(const model of [first,seven,large]){
    // The lamp looks along the heading from the foremost cell on it.
    assert.ok(model.lamp[0]>0&&near(model.lamp.slice(1),[0,0]));
    assert.equal(model.nose,model.lamp[0]);
  }
  assert.ok(large.stern>seven.stern);
  assert.ok(api.vesselScale(40)*large.stern>api.vesselScale(7)*seven.stern);
  assert.ok(api.tempo(40)>api.tempo(2));
  for(const model of [first,seven,large,api.craft()]){
    assert.deepEqual(Object.keys(model.parts),['cyan','violet','amber']);
    let reach=0;
    for(const mesh of [...Object.values(model.parts),model.light,model.berths])
      for(const [points] of mesh){
        assert.ok(points.length>=3&&points.every(point=>point.every(Number.isFinite)));
        for(const point of points)reach=Math.max(reach,Math.hypot(...point));
      }
    assert.ok(reach<=model.stern+1e-9,`reach ${reach} beyond ${model.stern}`);
  }
});

test('the launch tower is a faceted hyperboloid in four tiers',()=>{
  const tower=api.tower();
  assert.deepEqual(Object.keys(tower.parts),['cyan','violet','amber']);
  assert.equal(api.TOWER_TIERS,4);
  // Two bands of six triangles in each tint for every tier, and an inlaid ring at each of the five collars.
  const facets=mesh=>mesh.filter(([points,material])=>points.length===3&&material===1).length;
  assert.equal(facets(tower.parts.cyan),2*4*6);
  assert.equal(facets(tower.parts.violet),2*4*6);
  assert.ok(tower.parts.amber.length>=5*6);
  assert.ok(tower.light.length>0);
  let top=0;
  for(const mesh of [...Object.values(tower.parts),tower.light])
    for(const [points] of mesh){
      assert.ok(points.length>=3&&points.every(point=>point.every(Number.isFinite)));
      for(const point of points)top=Math.max(top,point[1]);
    }
  assert.ok(top>api.TOWER_TOP&&top<api.TOWER_TOP+0.2);
});

test('links carry the visitor language',()=>{
  assert.equal(api.portalUrl('zh'),'https://lean4human.org/zh/');
  assert.equal(api.portalUrl('en'),'https://lean4human.org/en/');
  assert.equal(api.problemUrl('zh','abc'),'https://lean4human.org/zh/problems/abc');
  assert.equal(api.contributorUrl('en',42),'https://lean4human.org/en/contributors/42');
  assert.equal(api.pageUrl('zh','problems'),'https://lean4human.org/zh/problems');
  assert.equal(api.pageUrl('fr','leaderboard'),'https://lean4human.org/en/leaderboard');
  assert.equal(api.agentUrl('zh'),'https://lean4human.org/zh/#agent-quickstart');
});

test('reported declarations lead to the correct atlas node and back to the citing proof', () => {
  const detail = { proofSha: '1'.repeat(40), libraryUse: {
    libraries: [{ name:'trureturing', revision: '2'.repeat(40) }],
    declarations: [
      {library:'trureturing',module:'D5.X',name:'X.one'},
      {library:'trureturing',module:'D5.X',name:'X.two'},
      {library:'trureturing',module:'D5.Missing',name:'Missing.one'},
      {library:'other',module:'D5.X',name:'unrelated'}]
  }};
  const state = api.proofUses({first_solution_use:{reports:{P:detail,Q:detail,R:{libraryUse:null}}}}, {'D5/X':0});
  assert.deepEqual(plain(state.byProblem.get('P')[0].declarations),['X.one','X.two']);
  assert.equal(state.byProblem.get('P')[0].revision, '2'.repeat(40));
  assert.deepEqual(plain(state.byNode.get(0).map(edge=>edge.problem)), ['P','Q']);
  assert.equal(state.byProblem.has('R'), false);
});
