import sys,asyncio
from playwright.async_api import async_playwright
import os
# Tests the built single-file app: run `npm run build` first (or `npm test`, which does both).
D=os.path.abspath(os.path.join(os.path.dirname(__file__),'..','dist','index.html'))
if not os.path.exists(D): sys.exit('dist/index.html missing: run `npm run build` (or `npm test`)')
F='file://'+D
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':390,'height':780},device_scale_factor=2,has_touch=True)
    errs=[]
    pg.on('console',lambda m: m.type in('error','warning') and errs.append(m.text))
    pg.on('pageerror',lambda e: errs.append('PAGEERR '+str(e)))
    await pg.goto(F);await pg.wait_for_timeout(1500)
    await pg.screenshot(path='/tmp/worlds-ant_w.png')
    for tab in ['ant','gro','lif','fra','for']:
      await pg.click(f'#tabs [data-p={tab}]');await pg.wait_for_timeout(1500)
      dna=await pg.input_value('#dna')
      await pg.screenshot(path=f'/tmp/worlds-{tab}_w.png')
      await pg.click('#mg');await pg.wait_for_timeout(2500)
      await pg.screenshot(path=f'/tmp/worlds-{tab}_g.png')
      # wheel zoom out on grid & measure frame time
      await pg.mouse.move(195,350)
      for _ in range(6): await pg.mouse.wheel(0,300)
      ft=await pg.evaluate("""()=>new Promise(r=>{let n=0,t0=performance.now();function f(){if(++n<30)requestAnimationFrame(f);else r((performance.now()-t0)/30)}requestAnimationFrame(f)})""")
      await pg.screenshot(path=f'/tmp/worlds-{tab}_gz.png')
      # tap select then open
      await pg.evaluate("()=>{worlds.cams.g={x:2.5*worlds.P,y:2.5*worlds.P,z:1}}")
      await pg.mouse.click(195,300);await pg.wait_for_timeout(200)
      sel=await pg.evaluate("()=>worlds.grid.sel&&worlds.grid.sel.dna")
      await pg.mouse.click(195,300);await pg.wait_for_timeout(500)
      mode=await pg.evaluate("()=>worlds.S.mode+' '+worlds.S.world.dna")
      # random, mutate-ish, preset
      await pg.click('#rn');await pg.wait_for_timeout(600)
      ok=await pg.evaluate("()=>worlds.validDNA(worlds.S.world.dna)")
      print(tab,'start',dna,'| frame ms zoomed-out grid %.1f'%ft,'| sel',sel,'| after taps',mode,'| rand valid',ok)
      await pg.click('#mw')
    # fractal dive
    await pg.click('#tabs [data-p=fra]');await pg.wait_for_timeout(800)
    await pg.select_option('#ps','Mandelbrot');await pg.wait_for_timeout(800)
    for _ in range(5): await pg.mouse.wheel(0,-300)
    await pg.click('#dive');await pg.wait_for_timeout(2500)
    print('dive ->',await pg.input_value('#dna'))
    await pg.screenshot(path='/tmp/worlds-fra_dive.png')
    # life editor
    await pg.click('#tabs [data-p=lif]');await pg.wait_for_timeout(500)
    await pg.fill('#dna','lif:0008000c46010001');await pg.click('#go')  # Conway B3/S23
    await pg.click('#cfg');await pg.click('#ed [data-row="B"] [data-n="6"]');await pg.click('#ed [data-row="D"] [data-n="4"]')
    print('life chips:',await pg.text_content('#lrule span'))
    await pg.click('#eapp2');await pg.wait_for_timeout(500)
    print('life cfg ->',await pg.input_value('#dna'),'(expect lif:0048001c..., B36/S234)')
    # formula editor incl. bad input
    await pg.click('#tabs [data-p=for]');await pg.wait_for_timeout(500)
    await pg.click('#cfg');await pg.fill('#cf','sin(x*');await pg.click('#eapp2')
    print('bad formula keeps editor open:',await pg.evaluate("()=>!document.getElementById('ed').hidden"))
    await pg.fill('#cf','sin(x*y*4+t)*cos(r*3)');await pg.click('#eapp2');await pg.wait_for_timeout(800)
    print('formula ->',await pg.input_value('#dna'))
    await pg.screenshot(path='/tmp/worlds-for_cfg.png')
    # ant editor + favourites + user's DNA
    await pg.click('#tabs [data-p=ant]');await pg.fill('#dna','ant:0102000200');await pg.click('#go');await pg.wait_for_timeout(300)
    await pg.click('#cfg');await pg.select_option('#ed select[data-e="0"][data-c="1"][data-k="t"]','6');await pg.click('#eapply')
    print('ant cfg ->',await pg.input_value('#dna'))
    await pg.click('#fv');await pg.click('#fl');await pg.wait_for_timeout(200)
    await pg.screenshot(path='/tmp/worlds-favs.png')
    await pg.click('#fp [data-g="0"]');await pg.wait_for_timeout(1500)
    print('fav->grid',await pg.evaluate("()=>worlds.S.mode+' '+worlds.S.page+' '+worlds.grid.src"))
    # cross-page fav: fav a fractal, use in grid from ant page, then World + Dive
    await pg.fill('#dna','fra:0019f8000000000000000000000000');await pg.click('#go');await pg.click('#fv')
    await pg.click('#tabs [data-p=ant]');await pg.click('#fl');await pg.click('#fp [data-g="0"]');await pg.wait_for_timeout(800)
    await pg.click('#mw');await pg.click('#dive');await pg.wait_for_timeout(500)
    print('cross-page fav ok:',await pg.evaluate("()=>worlds.S.page+' '+worlds.S.world.constructor.name"))
    # pinch via touch events on CDP
    cdp=await pg.context.new_cdp_session(pg)
    z0=await pg.evaluate("()=>worlds.cam().z")
    await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':150,'y':300,'id':1},{'x':240,'y':300,'id':2}]})
    for k in range(1,11):
      await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':150-k*8,'y':300,'id':1},{'x':240+k*8,'y':300,'id':2}]})
    await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    print('pinch zoom %.2f -> %.2f'%(z0,await pg.evaluate("()=>worlds.cam().z")))
    # grid locks: Langton with only the turns free is exactly an 8x8 atlas (64 distinct worlds, nothing outside)
    await pg.click('#tabs [data-p=ant]');await pg.fill('#dna','ant:000206');await pg.click('#go');await pg.click('#mg')
    for k in ['Ants','Colours','Strides']: await pg.click(f'#locks [data-lock="{k}"]')
    await pg.wait_for_function("()=>worlds.grid.space")  # the map is computed on the next frame and re-centres the camera
    # map coordinates are relative to the home tile; frame the whole 8x8 map
    await pg.evaluate("()=>{const[hx,hy]=worlds.grid.space.home.map(Number);worlds.cams.g={x:(4-hx)*worlds.P,y:(4-hy)*worlds.P,z:.6}}");await pg.wait_for_timeout(1500)
    print('ant locks:',await pg.evaluate("""()=>{const L=worlds.grid.space,ks=[...worlds.grid.cache.keys()],ts=[...worlds.grid.cache.values()];
      const[hx,hy]=L.home.map(Number),inside=ks.every(k=>{const[i,j]=k.split(',').map(Number);return i+hx>=0&&j+hy>=0&&i+hx<8&&j+hy<8});
      return 'layout '+L.w+'x'+L.h+' | tiles '+ts.length+' all inside '+inside+' | distinct '+new Set(ts.map(t=>t.dna)).size
        +' | strides locked '+ts.every(t=>t.spec.ents.every(e=>e.every(r=>r[1]===1)))+' | tile(3,5) turns '+JSON.stringify(worlds.grid.cache.get((3-hx)+','+(5-hy)).spec.ents[0].map(r=>r[0]))}"""))
    await pg.screenshot(path='/tmp/worlds-locks.png')
    await pg.click('#tabs [data-p=lif]');await pg.click('#locks [data-lock="Born"]');await pg.wait_for_timeout(800)
    print('life locks:',await pg.evaluate("""()=>{const ts=[...worlds.grid.cache.values()],B=ts.map(t=>t.B),S=ts.map(t=>t.S);
      return 'tiles '+ts.length+' | one Born rule '+(new Set(B).size===1)+' | distinct Survive '+new Set(S).size}"""))
    await pg.click('#mw')
    # Ants with rules locked (Ants+Turns+Strides), colours free: a finite 7-tile axis (2..8 colours)
    await pg.click('#tabs [data-p=ant]');await pg.fill('#dna','ant:000206');await pg.click('#go');await pg.click('#mg')
    for k in ['Colours','Turns']: await pg.click(f'#locks [data-lock="{k}"]')
    await pg.wait_for_function("()=>worlds.grid.space");await pg.evaluate("()=>{worlds.cams.g={x:3.5*worlds.P,y:.5*worlds.P,z:.5}}");await pg.wait_for_timeout(600)
    print('map hint:',await pg.text_content('#hint'))
    await pg.evaluate("()=>{worlds.cams.g.x=1e6;worlds.cams.g.y=-1e6}");await pg.wait_for_timeout(100)
    print('pan clamp:',await pg.evaluate("()=>{const L=worlds.grid.space,c=worlds.cams.g;return 'camera '+c.x.toFixed(0)+','+c.y.toFixed(0)+' (map '+Number(L.w)*worlds.P+' wide)'}"))
    print('ant colours axis:',await pg.evaluate("()=>{const L=worlds.grid.space,ts=[...worlds.grid.cache.values()];return 'layout '+L.w+'x'+L.h+' | tiles '+ts.length+' | colours '+ts.map(t=>t.spec.nc).sort().join(',')}"))
    # Life: the start is never random: 🎲 in World view keeps it, and every grid tile takes it from the world; the seed box reseeds them all
    await pg.click('#tabs [data-p=lif]');await pg.fill('#dna','lif:000800180c0312cd');await pg.click('#go')
    await pg.click('#rn');await pg.wait_for_timeout(100)
    # start = density byte, pattern bits of the flags byte, seed bytes (0c, 03 -> pattern 1, 12cd)
    print('life 🎲 keeps start:',await pg.evaluate("()=>{const d=worlds.S.world.dna;return d+' kept '+(d.slice(12,14)==='0c'&&(parseInt(d.slice(14,16),16)&14)===2&&d.slice(16,20)==='12cd')}"))
    await pg.fill('#dna','lif:000800180c0312cd');await pg.click('#go');await pg.click('#mg');await pg.wait_for_timeout(600)
    same_start="""()=>{const T=worlds.TYPES.lif,ts=[...worlds.grid.cache.values()].slice(0,12),c0=T.make(ts[0].dna,64).c;
      return ts.length+' tiles, '+new Set(ts.map(t=>t.B+'/'+t.S)).size+' rules, identical start '+ts.every(t=>T.make(t.dna,64).c.every((v,i)=>v===c0[i]))
        +', seeds '+[...new Set(ts.map(t=>T.seed.get(t.dna)))].join('/')}"""
    print('life same start:',await pg.evaluate(same_start))
    await pg.click('#lreseed');await pg.wait_for_timeout(600)
    print('life reseeded:',await pg.evaluate(same_start),'| seed box',await pg.input_value('#lseed'))
    await pg.click('#mw')
    # Ants direction modes: 2 directions -> only left/right turns in the world and every grid tile
    await pg.click('#tabs [data-p=ant]');await pg.fill('#dna','ant:000b0f05');await pg.click('#go')
    print('ant mode before:',await pg.evaluate("()=>document.getElementById('md').value"),'(an 8-dir world widens the mode)')
    await pg.select_option('#md','0');await pg.click('#mg');await pg.wait_for_timeout(800)
    print('ant 2-dir:',await pg.evaluate("""()=>{const ts=[...worlds.grid.cache.values()],ok=s=>s.ents.every(e=>e.every(r=>r[0]===2||r[0]===6));
      return 'world '+worlds.S.world.dna+' snapped '+ok(worlds.S.world.spec)+' | tiles '+ts.length+' all L/R '+ts.every(t=>ok(t.spec))}"""))
    await pg.select_option('#md','2');await pg.click('#mw')
    # atlas under load: pan the Growth grid across ~1500 tiles; the cache stays capped and every tile keeps its slot
    await pg.click('#tabs [data-p=gro]');await pg.click('#mg')
    for k in range(40):
      await pg.evaluate(f"()=>{{worlds.cams.g={{x:{k*6}*worlds.P,y:{(k%5)*6}*worlds.P,z:.45}}}}");await pg.wait_for_timeout(120)
    print('atlas:',await pg.evaluate("()=>JSON.stringify(worlds.tileStats())"))
    print('atlas round-trip:',await pg.evaluate("()=>JSON.stringify(worlds.atlasCheck())"))
    await pg.screenshot(path='/tmp/worlds-atlas.png');await pg.click('#mw')
    # world sizes: Large on every page renders at 3x and keeps the frame loop responsive
    await pg.select_option('#ws','2')
    for tab in ['ant','gro','lif','fra','for']:
      await pg.click(f'#tabs [data-p={tab}]');await pg.wait_for_timeout(1200)
      r=await pg.evaluate("""()=>new Promise(res=>{let n=0,t0=performance.now(),worst=0,last=t0;const f=()=>{const t=performance.now();worst=Math.max(worst,t-last);last=t;
        if(++n<45)requestAnimationFrame(f);else res('N '+worlds.S.world.N+' (base '+worlds.S.T.N+') | frame '+((t-t0)/n).toFixed(1)+'ms worst '+worst.toFixed(0))};requestAnimationFrame(f)})""")
      print('large',tab,r)
    await pg.screenshot(path='/tmp/worlds-large.png');await pg.select_option('#ws','0')
    print('back to small:',await pg.evaluate("()=>worlds.S.world.N"))
    # Infinite size: every page fills the stage and keeps going when panned far past its starting area (no wrap)
    await pg.select_option('#ws','3')
    for tab in ['ant','gro','lif','fra','for']:
      await pg.click(f'#tabs [data-p={tab}]');await pg.wait_for_timeout(1500)
      await pg.evaluate("()=>{const c=worlds.cams.w;c.x+=3*worlds.S.W/c.z;c.y-=2*worlds.S.H/c.z}");await pg.wait_for_timeout(1000)
      await pg.mouse.move(195,300)
      for _ in range(3): await pg.mouse.wheel(0,-300)
      await pg.wait_for_timeout(800)
      r=await pg.evaluate("""()=>{const w=worlds.S.world;return 'infinite '+('inf' in w)+' | start area '+w.N+' | '+document.getElementById('st').textContent+' | patches '+JSON.stringify(worlds.patchStats())}""")
      await pg.screenshot(path=f'/tmp/worlds-{tab}_inf.png')
      print('infinite',tab,r)
    await pg.select_option('#ws','0')
    # camera: reset, random and Mutate keep it; the fit button resets it (Fractals: no grid locks set by earlier steps)
    await pg.click('#tabs [data-p=fra]');await pg.wait_for_timeout(300)
    await pg.evaluate("()=>{const c=worlds.cams.w;c.x+=37;c.z*=1.7}");cw=await pg.evaluate("()=>JSON.stringify(worlds.cams.w)")
    await pg.click('#rs');await pg.click('#rn');kept=await pg.evaluate("()=>JSON.stringify(worlds.cams.w)")==cw
    await pg.click('#fc');fitted=await pg.evaluate("()=>JSON.stringify(worlds.cams.w)")!=cw
    await pg.click('#mg');await pg.evaluate("()=>{worlds.cams.g={x:333,y:-120,z:.8}}");await pg.click('#mu');await pg.click('#rn');await pg.wait_for_timeout(200)
    gkept=await pg.evaluate("()=>JSON.stringify(worlds.cams.g)")=='{"x":333,"y":-120,"z":0.8}'
    await pg.click('#fc');gfit=await pg.evaluate("()=>worlds.cams.g.x")!=333
    print('camera: world kept by reset/random',kept,'| world fit',fitted,'| grid kept by mutate/random',gkept,'| grid fit',gfit);await pg.click('#mw')
    # no-disco toggle: two different 2-colour ants share a palette in calm mode, differ in disco mode
    same="()=>{const T=worlds.TYPES.ant;return JSON.stringify(T.make('ant:000206',8).pal)===JSON.stringify(T.make('ant:000602',8).pal)}"
    await pg.click('#tabs [data-p=ant]');await pg.click('#dc');await pg.wait_for_timeout(300)
    calm=await pg.evaluate("()=>worlds.look.calm");s1=await pg.evaluate(same)
    await pg.screenshot(path='/tmp/worlds-calm.png')
    await pg.click('#dc');s2=await pg.evaluate(same)
    print('no disco: calm',calm,'| same palette calm',s1,'| same palette disco',s2)
    print('ERRORS:',errs or 'none')
    await b.close()
asyncio.run(main())
