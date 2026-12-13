/* A locally drawn national view. Switch to street tiles when the map needs more detail. */
function setupAtlas(map) {
  const overview = map.createPane('overview');
  overview.style.zIndex = '190';
  overview.style.pointerEvents = 'none';
  const base = L.layerGroup().addTo(map);
  const names = L.layerGroup().addTo(map);
  const renderer = L.svg({pane:'overview', padding:0.2});
  const style = {
    land: {fillColor:'#f2f3ee',color:'#c6d1d1',weight:1},
    france: {fillColor:'#e9f2e7',color:'#aec7bc',weight:1.35},
    river: {color:'#9acfea',weight:1.15,fill:false},
    road: {color:'#fff',weight:1.55,fill:false}
  };
  let loaded = false;
  const attribution = '<a href="https://www.naturalearthdata.com/">Natural Earth</a>';
  const osm = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution(osm);
  const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom:19, minZoom:8, noWrap:true, keepBuffer:1
  }).addTo(map);
  let failed=0, notified=false;
  streets.on('loading',()=>{failed=0});
  streets.on('tileerror',()=>{failed++});
  streets.on('load',()=>{
    if(map.getZoom()<7.5)return;
    if(failed&&!notified&&!map.getContainer().querySelector('.leaflet-tile-loaded')){
      notified=true;
      toast('Fond de rue indisponible. Les fiches et les repères restent accessibles.');
    }
  });
  function refreshBase(){
    const national = map.getZoom()<7.5;
    if (loaded && national !== map.hasLayer(base)) {
      if (national) base.addTo(map);
      else base.remove();
    }
    map.getContainer().style.background = national ? '#bde1f5' : '#e5eee9';
    if (!national) names.clearLayers();
  }
  async function draw(){
    const response = await fetch('france.json');
    if (!response.ok) throw new Error('Carte nationale indisponible');
    const data = await response.json();
    const add = kinds => L.geoJSON(data,{
      pane:'overview', renderer, interactive:false, smoothFactor:.4,
      filter:f=>kinds.includes(f.properties.kind),
      style:f=>({fillOpacity:1, ...style[f.properties.kind]})
    }).addTo(base);
    add(['land','france']);
    L.imageOverlay('relief.webp',[[36,-16],[57,22]],{
      interactive:false, opacity:.48,pane:'overview'
    }).addTo(base);
    add(['river','road']);
    loaded=true;
    map.attributionControl.addAttribution(attribution);
    refreshBase();
    queueLabels();
  }
  const places = [
    ['Paris',48.86,2.35],['Lyon',45.76,4.84],['Marseille',43.3,5.37],['Bordeaux',44.84,-.58],
    ['Lille',50.63,3.06],['Toulouse',43.61,1.44],['Nantes',47.22,-1.55],['Strasbourg',48.58,7.75],
    ['Rennes',48.11,-1.68],['Nice',43.7,7.26],['Montpellier',43.61,3.88],['Dijon',47.32,5.04],
    ['Clermont-Ferrand',45.78,3.09],['Rouen',49.44,1.09],['Brest',48.39,-4.49],
    ['Tours',47.39,.69],['Reims',49.26,4.03],['Grenoble',45.19,5.72],['Limoges',45.83,1.26],
    ['Ajaccio',41.92,8.74],['Genève',46.2,6.14],['Bruxelles',50.85,4.35],['Londres',51.51,-.13],
    ['Munich',48.14,11.58],['Turin',45.07,7.69],['Barcelone',41.39,2.17],['Bilbao',43.26,-2.93],
    ['Milan',45.46,9.19],['Caen',49.18,-.36],['Metz',49.12,6.18],['Orléans',47.9,1.9],
    ['Poitiers',46.58,.34],['Bayonne',43.49,-1.47],['Pau',43.3,-.37],['Amiens',49.89,2.3],
    ['Perpignan',42.7,2.89],['La Rochelle',46.16,-1.15],['Besançon',47.24,6.03],['Angers',47.47,-.55],
    ['Le Mans',48,.2],['Annecy',45.9,6.13],['Valence',44.93,4.89],['Saint-Étienne',45.44,4.39],
    ['Toulon',43.12,5.93],['Le Havre',49.49,.11],['Nancy',48.7,6.18],['Lorient',47.75,-3.36],
    ['Lausanne',46.52,6.63],['Zurich',47.38,8.54],['Bâle',47.56,7.59],['Francfort',50.11,8.68],
    ['Stuttgart',48.78,9.18],['Cologne',50.94,6.96],['Luxembourg',49.61,6.13],['Amsterdam',52.37,4.9],
    ['Saragosse',41.65,-.88],['Gênes',44.41,8.94],['Bologne',44.5,11.34],['Madrid',40.42,-3.7]
  ];
  const regions = [
    ['Espagne',42,-3.5],['Suisse',46.8,8.16],['Belgique',50.4,4.75],['Allemagne',49.4,10.48],
    ['Italie',44.6,10.5],['Royaume-Uni',51.66,-3.2],['Pays-Bas',52.13,5.6],
    ['Océan Atlantique',45.66,-5.24,'ocean'],['Manche',50.26,-2.2,'ocean'],['Mer Méditerranée',41.95,5.75,'ocean']
  ];
  // Keep the text outside station clusters. Offsets are limited to the radius of one symbol.
  function labels(){
    names.clearLayers();
    if (!loaded || map.getZoom()>=7.5) return;
    const container = map.getContainer();
    const bounds = container.getBoundingClientRect();
    const boxes = [...container.querySelectorAll('.leaflet-marker-pane .leaflet-marker-icon')].map(el=>{
      const r=el.getBoundingClientRect();
      return [r.left-bounds.left-3,r.top-bounds.top-3,r.right-bounds.left+3,r.bottom-bounds.top+3];
    });
    const compact=bounds.width<510;
    function place([name,lat,lon,t],major=false){
      const xy=map.latLngToContainerPoint([lat,lon]);
      const w=name.length*(compact?6:major?8:7.1)+8;
      if(xy.x<-10 || xy.y<-10 || xy.y>bounds.height+10 || xy.x>bounds.width+10) return;
      const candidates = t?[[0,0]]:[[0,0],[0,30],[0,-30],[w/2+21,0],[-w/2-21,0],[0,39],[0,-39],[w/2+18,20],[-w/2-18,-20]];
      for(const [x,y] of candidates){
        const left=xy.x+x-w/2,top=xy.y+y-8;
        if(left<1||left+w>bounds.width||top<0||top+16>bounds.height)continue;
        if(boxes.some(([l,u,r,d])=>left+w>=l&&left<=r&&top+16>=u&&top<=d))continue;
        boxes.push([left-4,top-5,left+w+4,top+21]);
        L.marker([lat,lon],{interactive:false,keyboard:false,pane:'overview',icon:L.divIcon({
          className:t || 'city-label'+(major?' major':''),html:name,iconSize:[w,16],iconAnchor:[w/2-x,8-y]
        })}).addTo(names);
        break;
      }
    }
    places.slice(0,10).forEach(p=>place(p,true));
    regions.forEach(([s,a,b,c])=>place([s,a,b,c||'country']));
    places.slice(10,compact?23:map.getZoom()<6.3?38:undefined).forEach(p=>place(p));
  }
  let frame;
  function queueLabels(){cancelAnimationFrame(frame);frame=requestAnimationFrame(labels)}
  map.on('zoomend',refreshBase).on('moveend resize',queueLabels);
  draw().catch(()=>{
    streets.options.minZoom=4;
    streets.remove().addTo(map);
  });
  return queueLabels;
}
