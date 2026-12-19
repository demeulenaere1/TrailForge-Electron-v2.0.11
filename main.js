const{app,BrowserWindow,ipcMain,dialog,shell}=require('electron'),fs=require('fs'),path=require('path'),crypto=require('crypto'),initSqlJs=require('sql.js');let win,db,reportWin,last=0;const appVersion=require('./package.json').version,shortVersion=appVersion.split('.').slice(0,2).join('.'),wait=ms=>new Promise(r=>setTimeout(r,ms));function cp(){return app.isPackaged?path.join(process.resourcesPath,'config.json'):path.join(__dirname,'config.json')}function cfg(){let d={defaultLatitude:39.1638,defaultLongitude:-119.7674,defaultZoom:10,smartRouting:{maximumEndpointSnapMeters:35},elevation:{sampleSpacingMeters:75,maximumSamples:95},automaticPoi:{enabled:true,provider:'hybrid',overpassMirrors:['https://overpass.kumi.systems/api/interpreter','https://overpass-api.de/api/interpreter','https://lz4.overpass-api.de/api/interpreter','https://z.overpass-api.de/api/interpreter'],overpassTimeoutMs:8500,nominatimTimeoutMs:3500,searchPaddingDegrees:.05,corridorRadiusMeters:1500,corridorSampleMeters:1200,maximumRawResults:500,searchTerms:['pass','saddle','gap','col','lake','pond','reservoir','peak','summit','mountain','campground'],keywordGroups:{Pass:['pass','saddle','gap','col'],Lake:['lake','pond','reservoir','lagoon'],Summit:['peak','summit','mountain','mount'],Camp:['camp','campground','shelter'],Water:['spring','drinking water']},acceptanceYards:{Pass:350,Lake:1000,Summit:350,Camp:250,Custom:150}}};try{let c=JSON.parse(fs.readFileSync(cp()));return{...d,...c,smartRouting:{...d.smartRouting,...c.smartRouting},elevation:{...d.elevation,...c.elevation},automaticPoi:{...d.automaticPoi,...c.automaticPoi,acceptanceYards:{...d.automaticPoi.acceptanceYards,...c.automaticPoi?.acceptanceYards},keywordGroups:{...d.automaticPoi.keywordGroups,...c.automaticPoi?.keywordGroups}}}}catch{return d}}const dir=()=>path.join(app.getPath('userData'),'data'),dbp=()=>path.join(dir(),'trailforge.db');function persist(){fs.writeFileSync(dbp(),Buffer.from(db.export()))}function all(q,p=[]){let s=db.prepare(q);s.bind(p);let a=[];while(s.step())a.push(s.getAsObject());s.free();return a}function one(q,p=[]){return all(q,p)[0]||null}async function initDb(){fs.mkdirSync(dir(),{recursive:true});let SQL=await initSqlJs({locateFile:f=>path.join(__dirname,'node_modules/sql.js/dist',f)});db=fs.existsSync(dbp())?new SQL.Database(fs.readFileSync(dbp())):new SQL.Database();db.run(`CREATE TABLE IF NOT EXISTS routes(id TEXT PRIMARY KEY,name TEXT,description TEXT DEFAULT '',region TEXT DEFAULT '',category TEXT DEFAULT '',tags TEXT DEFAULT '[]',favorite INTEGER DEFAULT 0,completed INTEGER DEFAULT 0,created_at TEXT,modified_at TEXT,last_opened TEXT,route_json TEXT,distance_m REAL DEFAULT 0,gain_m REAL DEFAULT 0,cover_photo_id TEXT)`);for(let[n,t]of[['description',"TEXT DEFAULT ''"],['region',"TEXT DEFAULT ''"],['category',"TEXT DEFAULT ''"],['tags',"TEXT DEFAULT '[]'"],['favorite','INTEGER DEFAULT 0'],['completed','INTEGER DEFAULT 0'],['last_opened','TEXT'],['distance_m','REAL DEFAULT 0'],['gain_m','REAL DEFAULT 0']])try{db.run(`ALTER TABLE routes ADD COLUMN ${n} ${t}`)}catch{}persist()}function create(){win=new BrowserWindow({width:1580,height:950,minWidth:1050,minHeight:700,title:`TrailForge ${appVersion}`,icon:path.join(__dirname,'assets/icon.ico'),webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});win.loadFile('src/index.html')}app.whenReady().then(async()=>{await initDb();initTripSchema();create()});app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});ipcMain.handle('config',()=>cfg());ipcMain.handle('route',async(_,coordinates)=>{let c=cfg(),key=c.openRouteServiceApiKey;if(!key||key.startsWith('PASTE_'))return{ok:false,kind:'configuration',message:'HEIGIT key not configured'};let gap=Math.max(0,450-(Date.now()-last));if(gap)await wait(gap);last=Date.now();let ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),30000);try{let r=await fetch('https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson',{method:'POST',headers:{Authorization:key,'Content-Type':'application/json'},body:JSON.stringify({coordinates,elevation:true,instructions:false}),signal:ctl.signal});clearTimeout(tm);if(r.ok)return{ok:true,data:await r.json()};if([400,404].includes(r.status))return{ok:false,kind:'no-route',message:'No route found'};return{ok:false,kind:'temporary',message:`Routing returned ${r.status}`}}catch(e){clearTimeout(tm);return{ok:false,kind:'temporary',message:e.name==='AbortError'?'Routing timed out':'Routing unavailable'}}});ipcMain.handle('search',async(_,q)=>{let u=new URL('https://nominatim.openstreetmap.org/search');u.searchParams.set('format','jsonv2');u.searchParams.set('limit','12');u.searchParams.set('q',q);let r=await fetch(u,{headers:{'User-Agent':`TrailForgeDesktop/${appVersion}`}});if(!r.ok)throw new Error(`Search ${r.status}`);return r.json()});ipcMain.handle('elevation',async(_,p)=>{let r=await fetch(`https://api.opentopodata.org/v1/srtm90m?locations=${encodeURIComponent(p.map(x=>x.join(',')).join('|'))}`);if(!r.ok)throw new Error(`Elevation ${r.status}`);return r.json()});ipcMain.handle('pois',async(_,request)=>{const c=cfg(),bbox=Array.isArray(request)?request:request.bbox,samples=Array.isArray(request?.samples)?request.samples:[],[south,west,north,east]=bbox,max=c.automaticPoi.maximumRawResults||500,mirrors=c.automaticPoi.overpassMirrors||[];let items=[],diagnostics=[],provider='Overpass';const selectors=[`nwr["name"]["natural"="water"](${south},${west},${north},${east});`,`nwr["name"]["water"](${south},${west},${north},${east});`,`nwr["name"]["natural"="lake"](${south},${west},${north},${east});`,`nwr["name"]["mountain_pass"="yes"](${south},${west},${north},${east});`,`nwr["name"]["natural"="peak"](${south},${west},${north},${east});`,`nwr["name"]["tourism"="camp_site"](${south},${west},${north},${east});`,`nwr["name"~"Pass|Saddle|Gap|Col|Lake|Pond|Reservoir|Peak|Summit|Mountain",i](${south},${west},${north},${east});`];const radius=c.automaticPoi.corridorRadiusMeters||1500;for(const p of samples.slice(0,30)){selectors.push(`nwr["name"]["natural"="water"](around:${radius},${p[0]},${p[1]});`,`nwr["name"]["water"](around:${radius},${p[0]},${p[1]});`,`nwr["name"]["mountain_pass"="yes"](around:${radius},${p[0]},${p[1]});`,`nwr["name"~"Pass|Saddle|Gap|Col|Lake|Pond|Reservoir",i](around:${radius},${p[0]},${p[1]});`)}const oq=`[out:json][timeout:25];(${selectors.join('')});out center tags ${max};`,body=new URLSearchParams({data:oq});for(const endpoint of mirrors){const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),c.automaticPoi.overpassTimeoutMs||8500);try{const resp=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','User-Agent':`TrailForgeDesktop/${appVersion}`},body,signal:ctl.signal});clearTimeout(tm);if(!resp.ok){diagnostics.push({provider:endpoint,status:`HTTP ${resp.status}`,count:0});continue}const d=await resp.json();items=d.elements.map(x=>({osmId:`${x.type}/${x.id}`,lat:x.lat??x.center?.lat,lng:x.lon??x.center?.lon,name:x.tags?.name||'',displayName:x.tags?.name||'',osmClass:x.tags?.natural||x.tags?.place||x.tags?.tourism||'',osmType:x.tags?.water||x.tags?.mountain_pass||'',tags:x.tags||{},source:'Overpass'})).filter(x=>x.name&&Number.isFinite(x.lat)&&Number.isFinite(x.lng));diagnostics.push({provider:endpoint,status:'ok',count:items.length});if(items.length)break}catch(e){clearTimeout(tm);diagnostics.push({provider:endpoint,status:e.name==='AbortError'?'timeout':'failed',count:0})}}if(!items.length){provider='Nominatim fallback';const viewbox=`${west},${north},${east},${south}`;for(const term of c.automaticPoi.searchTerms||[]){const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),c.automaticPoi.nominatimTimeoutMs||3500);try{const u=new URL('https://nominatim.openstreetmap.org/search');u.searchParams.set('format','jsonv2');u.searchParams.set('limit','30');u.searchParams.set('bounded','1');u.searchParams.set('viewbox',viewbox);u.searchParams.set('q',term);const resp=await fetch(u,{headers:{'User-Agent':`TrailForgeDesktop/${appVersion}`},signal:ctl.signal});clearTimeout(tm);if(!resp.ok){diagnostics.push({provider:`Nominatim: ${term}`,status:`HTTP ${resp.status}`,count:0});continue}const rows=await resp.json();diagnostics.push({provider:`Nominatim: ${term}`,status:'ok',count:rows.length});items.push(...rows.map(x=>({osmId:`${x.osm_type}/${x.osm_id}`,lat:+x.lat,lng:+x.lon,name:x.name||String(x.display_name).split(',')[0],displayName:x.display_name,osmClass:x.class,osmType:x.type,tags:{name:x.name,type:x.type,class:x.class,searchTerm:term},source:'Nominatim'})))}catch(e){clearTimeout(tm);diagnostics.push({provider:`Nominatim: ${term}`,status:e.name==='AbortError'?'timeout':'failed',count:0})}}}items=[...new Map(items.map(x=>[x.osmId,x])).values()];return{items,diagnostics,provider,rawNames:items.slice(0,300).map(x=>x.name)}});ipcMain.handle('poiDiagnostics:open',async(_,d)=>{const html=`<!doctype html><html><head><meta charset="utf-8"><title>TrailForge POI Diagnostics</title><style>body{font:14px Segoe UI;margin:20px;color:#173126}h1,h2{color:#173c2c}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccd6cf;padding:6px;text-align:left}pre{white-space:pre-wrap;background:#f4f6f4;padding:10px;max-height:380px;overflow:auto}.good{color:#176c3a}.bad{color:#9b3b26}</style></head><body><h1>TrailForge POI Diagnostics</h1><p><b>Provider used:</b> ${d.provider||''}</p><h2>Active Keyword Searches</h2><pre>${(d.searchTerms||[]).join(', ')}</pre><h2>Configured Acceptance Distances</h2><pre>${Object.entries(d.acceptanceYards||{}).map(([k,v])=>`${k}: ${v} yd`).join('\n')}</pre><h2>Overpass Strategy</h2><pre>Mirrors:
${(d.overpassMirrors||[]).join('\n')}

Route corridor radius: ${d.corridorRadiusMeters||''} m
Route sample spacing: ${d.corridorSampleMeters||''} m</pre><h2>Provider Results</h2><table><tr><th>Query/Provider</th><th>Status</th><th>Count</th></tr>${(d.diagnostics||[]).map(x=>`<tr><td>${x.provider}</td><td class="${x.status==='ok'?'good':'bad'}">${x.status}</td><td>${x.count}</td></tr>`).join('')}</table><h2>Filtering</h2><p>Candidates: ${d.candidates||0}<br>Accepted: ${d.accepted||0}<br>Rejected: ${d.rejected||0}</p><h2>Raw Names Returned</h2><pre>${(d.rawNames||[]).join('\n')||'No named features returned.'}</pre><h2>Rejected Features</h2><pre>${(d.rejectedNames||[]).join('\n')||'None'}</pre></body></html>`;const dw=new BrowserWindow({width:820,height:720,title:'TrailForge POI Diagnostics'});await dw.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));return true});ipcMain.handle('list',(_,f={})=>{let q='SELECT * FROM routes WHERE 1=1',p=[];if(f.search){q+=' AND (name LIKE ? OR region LIKE ? OR category LIKE ? OR tags LIKE ?)';let x=`%${f.search}%`;p.push(x,x,x,x)}if(f.filter==='favorite')q+=' AND favorite=1';if(f.filter==='planned')q+=' AND completed=0';if(f.filter==='completed')q+=' AND completed=1';q+=' ORDER BY favorite DESC,COALESCE(last_opened,modified_at) DESC';return all(q,p).map(x=>({...x,tags:JSON.parse(x.tags||'[]')}))});ipcMain.handle('get',(_,id)=>{let r=one('SELECT * FROM routes WHERE id=?',[id]);if(!r)return null;db.run('UPDATE routes SET last_opened=? WHERE id=?',[new Date().toISOString(),id]);persist();return{...r,tags:JSON.parse(r.tags||'[]'),route:JSON.parse(r.route_json)}});ipcMain.handle('save',(_,x)=>{let now=new Date().toISOString(),id=x.id||crypto.randomUUID(),old=one('SELECT created_at FROM routes WHERE id=?',[id]);db.run(`INSERT INTO routes(id,name,description,region,category,tags,favorite,completed,created_at,modified_at,last_opened,route_json,distance_m,gain_m) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,region=excluded.region,category=excluded.category,tags=excluded.tags,favorite=excluded.favorite,completed=excluded.completed,modified_at=excluded.modified_at,last_opened=excluded.last_opened,route_json=excluded.route_json,distance_m=excluded.distance_m,gain_m=excluded.gain_m`,[id,x.name,x.description,x.region,x.category,JSON.stringify(x.tags),x.favorite?1:0,x.completed?1:0,old?.created_at||now,now,now,JSON.stringify(x.route),x.distance_m||0,x.gain_m||0]);persist();return{id}});ipcMain.handle('remove',(_,id)=>{db.run('DELETE FROM trip_routes WHERE route_id=?',[id]);db.run('DELETE FROM routes WHERE id=?',[id]);persist()});ipcMain.handle('duplicate',(_,id)=>{let r=one('SELECT * FROM routes WHERE id=?',[id]),nid=crypto.randomUUID(),now=new Date().toISOString();db.run(`INSERT INTO routes(id,name,description,region,category,tags,favorite,completed,created_at,modified_at,last_opened,route_json,distance_m,gain_m) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[nid,r.name+' Copy',r.description,r.region,r.category,r.tags,0,0,now,now,now,r.route_json,r.distance_m,r.gain_m]);persist();return nid});ipcMain.handle('export',async(_,{content,defaultName,type})=>{let d=await dialog.showSaveDialog(win,{defaultPath:defaultName,filters:[{name:type==='gpx'?'GPX Route':'Google Earth KML',extensions:[type]}]});if(!d.canceled){fs.writeFileSync(d.filePath,content);return d.filePath}});ipcMain.handle('earth',async(_,k)=>{
  if(typeof k!=='string'||!k.trim())throw new Error('No KML data was provided');
  let p=path.join(app.getPath('temp'),`TrailForge-${crypto.randomUUID()}.kml`);
  fs.writeFileSync(p,k,'utf8');
  const error=await shell.openPath(p);
  if(error)return error;
  return true;
});ipcMain.handle("report", async (_, d) => {
  try {
    let full = await win.webContents.capturePage(),
      scale = full.getSize().width / win.getContentSize()[0],
      crop = {
        x: Math.round(d.mapRect.x * scale),
        y: Math.round(d.mapRect.y * scale),
        width: Math.round(d.mapRect.width * scale),
        height: Math.round(d.mapRect.height * scale),
      },
      map = full.crop(crop),
      folder = path.join(app.getPath("temp"), "TrailForgeReport");
    fs.mkdirSync(folder, { recursive: true });
    let mp = path.join(folder, "map.png"),
      ep = path.join(folder, "elev.png"),
      hp = path.join(folder, "report.html");
    fs.writeFileSync(mp, map.toPNG());
    fs.writeFileSync(ep, Buffer.from(d.profileData.split(",")[1], "base64"));
    let fu = (p) => "file:///" + p.replace(/\\/g, "/"),
      html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <title>TrailForge Route Report</title>
    <style>
      @page {
        size: A4 landscape;
        margin: 10mm;
      }

      * {
        box-sizing: border-box;
      }

      body {
        margin: 0;
        color: #173126;
        font: 14px Segoe UI, Arial, sans-serif;
      }

      .bar {
        background: #173c2c;
        color: white;
        padding: 10px;
      }

      .bar button {
        float: right;
      }

      .page {
        min-height: 175mm;
        padding: 10mm;
        break-after: page;
        page-break-after: always;
      }

      .page:last-child {
        break-after: auto;
        page-break-after: auto;
      }

      .stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px;
      }

      .stats div {
        padding: 12px;
        background: #edf4ef;
      }

      .roadbook {
        margin-top: 12px;
      }

      .roadbook h2 {
        margin: 12px 0 6px;
      }

      .roadbookRows .road {
        display: grid;
        grid-template-columns: 75px 1fr 100px 70px;
        padding: 3px 5px;
        border-bottom: 1px solid #ddd;
        font-size: 11px;
        break-inside: avoid;
        page-break-inside: avoid;
      }

      .roadbookRows .road:nth-child(even) {
        background: #f4f6f4;
      }

      .roadbookRows .roadbookDay {
        margin-top: 6px;
        padding: 4px 5px;
        border-bottom: 1px solid #173126;
        background: #edf4ef;
        font-size: 11px;
      }

      img {
        width: 100%;
        height: 140mm;
        object-fit: contain;
      }

      @media print {
        .bar {
          display: none;
        }

        .page {
          height: 188mm;
          min-height: 0;
          padding: 0;
          break-inside: avoid;
          page-break-inside: avoid;
        }

        .page:last-child {
          break-after: auto;
          page-break-after: auto;
        }
      }
    </style>
  </head>
  <body>
    <div class="bar">TrailForge Route Report<button onclick="window.print()">Print / Save PDF</button></div>
    <section class="page summary-page">
      <h1>${d.title}</h1>
      <div class="stats">${d.stats}</div>
      <div class="roadbook">
        <h2>Roadbook</h2>
        <div class="roadbookRows">${d.roadbook || "<p>No points of interest.</p>"}</div>
      </div>
    </section>
    <section class="page">
      <h2>Full Route Map</h2>
      <img src="${fu(mp)}">
    </section>
    <section class="page">
      <h2>Elevation Profile</h2>
      <img src="${fu(ep)}">
    </section>
  </body>
</html>`;
    fs.writeFileSync(hp, html);
    reportWin = new BrowserWindow({
      width: 1200,
      height: 850,
      title: "TrailForge Print Preview",
    });
    await reportWin.loadFile(hp);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e.message };
  }
});

let tripSchemaReady = false;
function initTripSchema() {
  if (tripSchemaReady) return;
  db.run(
    "CREATE TABLE IF NOT EXISTS trips(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL,modified_at TEXT NOT NULL)",
  );
  db.run(
    "CREATE TABLE IF NOT EXISTS trip_routes(trip_id TEXT NOT NULL,route_id TEXT NOT NULL,day_order INTEGER NOT NULL,PRIMARY KEY(trip_id,route_id))",
  );
  db.run(
    "CREATE INDEX IF NOT EXISTS trip_routes_order ON trip_routes(trip_id,day_order)",
  );
  persist();
  tripSchemaReady = true;
}
function validateTripRouteIds(routeIds, minimum = 0) {
  if (
    !Array.isArray(routeIds) ||
    routeIds.length < minimum ||
    routeIds.some((routeId) => typeof routeId !== "string" || !routeId)
  )
    throw new Error("Invalid saved project list");
  if (new Set(routeIds).size !== routeIds.length)
    throw new Error("A saved project cannot appear twice in a trip");
  routeIds.forEach((routeId) => {
    if (!one("SELECT id FROM routes WHERE id=?", [routeId]))
      throw new Error("A saved project in this trip no longer exists");
  });
  return routeIds;
}
ipcMain.handle("trip:list", () => {
  initTripSchema();
  return all(
    "SELECT t.id,t.name,COUNT(r.id) AS route_count,COALESCE(SUM(r.distance_m),0) AS distance_m FROM trips t LEFT JOIN trip_routes tr ON tr.trip_id=t.id LEFT JOIN routes r ON r.id=tr.route_id GROUP BY t.id,t.name ORDER BY t.modified_at DESC",
  );
});
ipcMain.handle("trip:get", (_, id) => {
  initTripSchema();
  const trip = one("SELECT id,name FROM trips WHERE id=?", [id]);
  if (!trip) return null;
  const stages = all(
    "SELECT r.*,tr.day_order FROM trip_routes tr JOIN routes r ON r.id=tr.route_id WHERE tr.trip_id=? ORDER BY tr.day_order",
    [id],
  ).map((stage) => ({
    ...stage,
    tags: JSON.parse(stage.tags || "[]"),
    route: JSON.parse(stage.route_json || "{}"),
  }));
  return { ...trip, stages };
});
ipcMain.handle("trip:create", (_, input) => {
  initTripSchema();
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (!name) throw new Error("Trip name is required");
  const routeIds = validateTripRouteIds(input?.routeIds);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.run("BEGIN TRANSACTION");
  try {
    db.run("INSERT INTO trips(id,name,created_at,modified_at) VALUES(?,?,?,?)", [
      id,
      name,
      now,
      now,
    ]);
    routeIds.forEach((routeId, dayOrder) =>
      db.run(
        "INSERT INTO trip_routes(trip_id,route_id,day_order) VALUES(?,?,?)",
        [id, routeId, dayOrder],
      ),
    );
    db.run("COMMIT");
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }
  persist();
  return id;
});
ipcMain.handle("trip:save", (_, input) => {
  initTripSchema();
  const id = input?.id;
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  if (typeof id !== "string" || !one("SELECT id FROM trips WHERE id=?", [id]))
    throw new Error("Trip not found");
  if (!name) throw new Error("Trip name is required");
  const routeIds = validateTripRouteIds(input?.routeIds);
  db.run("BEGIN TRANSACTION");
  try {
    db.run("UPDATE trips SET name=?,modified_at=? WHERE id=?", [
      name,
      new Date().toISOString(),
      id,
    ]);
    db.run("DELETE FROM trip_routes WHERE trip_id=?", [id]);
    routeIds.forEach((routeId, dayOrder) =>
      db.run(
        "INSERT INTO trip_routes(trip_id,route_id,day_order) VALUES(?,?,?)",
        [id, routeId, dayOrder],
      ),
    );
    db.run("COMMIT");
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }
  persist();
  return id;
});
ipcMain.handle("trip:delete", (_, id) => {
  initTripSchema();
  if (typeof id !== "string" || !one("SELECT id FROM trips WHERE id=?", [id]))
    throw new Error("Trip not found");
  db.run("BEGIN TRANSACTION");
  try {
    db.run("DELETE FROM trip_routes WHERE trip_id=?", [id]);
    db.run("DELETE FROM trips WHERE id=?", [id]);
    db.run("COMMIT");
  } catch (error) {
    db.run("ROLLBACK");
    throw error;
  }
  persist();
});
ipcMain.handle("earth:web", async () => {
  await shell.openExternal("https://earth.google.com/web/");
  return true;
});