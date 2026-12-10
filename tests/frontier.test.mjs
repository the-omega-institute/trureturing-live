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

test('a constellation is one tree, each proposition tied to an earlier one',()=>{
  const positions=[[0,0,0,1],[1,0,0,1],null,[0.1,0,0,2],[0.9,0.1,0,1],[0.12,0,0,2]];
  const edges=plain(api.constellation(positions));
  assert.equal(edges.length,4);
  for(const [from,to] of edges)assert.ok(from<to&&positions[from]&&positions[to]);
  assert.deepEqual(edges,[[0,1],[0,3],[1,4],[3,5]]);
});

test('the mothership grows with its crew and lights one berth per docked discoverer',()=>{
  const small=api.vessel(2,2),large=api.vessel(40,40);
  assert.equal(small.bands.length,2);
  assert.equal(small.bands[0].berths.length+small.bands[1].berths.length,2*8);
  assert.equal(large.bands[0].berths.length+large.bands[1].berths.length,40*8);
  assert.ok(api.vesselScale(40)>api.vesselScale(2));
  assert.ok(api.tempo(40)>api.tempo(2));
  for(const mesh of [small.hull,small.light,...small.bands.map(band=>band.faces),api.tower().frame,api.tower().light,api.craft().hull])
    for(const [points] of mesh)assert.ok(points.length>=3&&points.every(point=>point.every(Number.isFinite)));
});

test('links carry the visitor language',()=>{
  assert.equal(api.portalUrl('zh'),'https://lean4human.org/zh/');
  assert.equal(api.portalUrl('en'),'https://lean4human.org/en/');
  assert.equal(api.problemUrl('zh','abc'),'https://lean4human.org/zh/problems/abc');
  assert.equal(api.contributorUrl('en',42),'https://lean4human.org/en/contributors/42');
});
