import sys,asyncio
from playwright.async_api import async_playwright
import os
F='file://'+os.path.abspath(os.path.join(os.path.dirname(__file__),'..','index.html'))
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
      await pg.evaluate("()=>{cams.g={x:2.5*P,y:2.5*P,z:1}}")
      await pg.mouse.click(195,300);await pg.wait_for_timeout(200)
      sel=await pg.evaluate("()=>grid.sel&&grid.sel.dna")
      await pg.mouse.click(195,300);await pg.wait_for_timeout(500)
      mode=await pg.evaluate("()=>mode+' '+world.dna")
      # random, mutate-ish, preset
      await pg.click('#rn');await pg.wait_for_timeout(600)
      ok=await pg.evaluate("()=>validDNA(world.dna)")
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
    await pg.click('#cfg');await pg.fill('#cb','36');await pg.click('#eapp2');await pg.wait_for_timeout(500)
    print('life cfg ->',await pg.input_value('#dna'))
    # formula editor incl. bad input
    await pg.click('#tabs [data-p=for]');await pg.wait_for_timeout(500)
    await pg.click('#cfg');await pg.fill('#cf','sin(x*');await pg.click('#eapp2')
    print('bad formula keeps editor open:',await pg.evaluate("()=>!$('ed').hidden"))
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
    print('fav->grid',await pg.evaluate("()=>mode+' '+page+' '+grid.src"))
    # cross-page fav: fav a fractal, use in grid from ant page, then World + Dive
    await pg.fill('#dna','fra:0019f8000000000000000000000000');await pg.click('#go');await pg.click('#fv')
    await pg.click('#tabs [data-p=ant]');await pg.click('#fl');await pg.click('#fp [data-g="0"]');await pg.wait_for_timeout(800)
    await pg.click('#mw');await pg.click('#dive');await pg.wait_for_timeout(500)
    print('cross-page fav ok:',await pg.evaluate("()=>page+' '+world.constructor.name"))
    # pinch via touch events on CDP
    cdp=await pg.context.new_cdp_session(pg)
    z0=await pg.evaluate("()=>cam().z")
    await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':150,'y':300,'id':1},{'x':240,'y':300,'id':2}]})
    for k in range(1,11):
      await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':150-k*8,'y':300,'id':1},{'x':240+k*8,'y':300,'id':2}]})
    await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
    print('pinch zoom %.2f -> %.2f'%(z0,await pg.evaluate("()=>cam().z")))
    print('ERRORS:',errs or 'none')
    await b.close()
asyncio.run(main())
