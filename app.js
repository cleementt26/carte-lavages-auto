/* global L, setupAtlas, setupRoute */
'use strict';
const $ = s=>document.querySelector(s);
const $$ = s=>[...document.querySelectorAll(s)];
const mobile = matchMedia('(max-width:820px)');
const format = n=>n.toLocaleString('fr-FR').replace(/\u202f/g,'\u00a0');
const plural = n=>format(n)+' station'+(n>1?'s':'');
const distance = km=>km<1?Math.round(km*1000)+' m':km.toLocaleString('fr-FR',{maximumFractionDigits:km<10?1:0})+' km';
const icon = id=>`<svg class="ico" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const art = id=>`<svg class="art" aria-hidden="true"><use href="#art-${id}"/></svg>`;
const esc = s=>String(s??'').replace(/[<>"'&]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean = str=>String(str||'').toLocaleLowerCase('fr').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').replace(/œ/g,'oe').replace(/[^a-z0-9]+/g,' ')
  .replace(/\bst\b/g,'saint').replace(/\bste\b/g,'sainte').trim();
const decoder=document.createElement('textarea');
function decode(s){
  for(let n=0;n<3 && s.includes('&');n++){
    s=s.replace(/&(?:#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]+);/gi,token=>{
      decoder.innerHTML=token;
      return decoder.value;
    });
  }
  return s;
}
function read(key,fallback){
  try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}
}
function persist(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));return true}
  catch{return false}
}
let toastTimeout;
function toast(message){
  clearTimeout(toastTimeout);
  $('#toast').textContent=message;
  $('#toast').hidden=false;
  toastTimeout=setTimeout(()=>$('#toast').hidden=true,3300);
}
const methods={
  contactless:['Sans contact','Sans contact automatique','Un bras robotisé ou un portique projette les produits et rince la voiture sans brosse. Dans un centre mixte, choisis bien le programme sans contact.'],
  rollers:['Rouleaux','Rouleaux automatiques','Le portique ou le tunnel utilise des brosses au contact de la carrosserie. Le lavage et le séchage dépendent de la formule choisie.'],
  pressure:['Haute pression','Haute pression manuelle','Tu diriges la lance et choisis les zones à nettoyer, comme les jantes et les passages de roue. Certaines pistes ont aussi une brosse en option.'],
  hand:['Detailing','Detailing professionnel','Un professionnel réalise les finitions à la main. Les prestations peuvent inclure le lustrage ou le traitement des micro-rayures. Vérifie le besoin de rendez-vous.']
};
const equipment={
  vacuum:['Aspirateur',/Aspirateur/i],blow:['Souffleur',/Souffleur/i],carpet:['Lave-tapis',/lave[ -]tapis/i],
  perfume:['Parfumeur',/Parfumeur/i],air:['Gonflage',/Gonfl(eur|age)/i],bike:['Deux-roues',/deux[ -]roues/i]
};
const extra={precise:'Position précise',total:'Total Wash'};
const favStore=read('wash2-favorites',[]);
const favorites=new Set(Array.isArray(favStore)?favStore.map(Number).filter(Number.isFinite):[]);
const savedNotes=read('wash2-notes',{});
const notes=savedNotes&&typeof savedNotes==='object'&&!Array.isArray(savedNotes)?savedNotes:{};
const stations=new Map();
const state={
  filters:new Set(),favorites:false,term:'',sort:'smart',area:null,origin:null,route:null,selected:null,
  ready:false,limit:40,results:[],osmKeys:new Set()
};
const map=L.map('map',{zoomControl:false,zoomSnap:.1,minZoom:4,maxZoom:19,zoomDelta:1,
  maxBounds:[[35,-17],[58,23]],maxBoundsViscosity:.85,zoomAnimation:false,markerZoomAnimation:false});
const nationalBounds=[[41.96,-5.22],[51.35,8.48]];
function national(){
  const padding=mobile.matches?[14,17]:[41,42];
  map.fitBounds(nationalBounds,{padding,maxZoom:6.7,animate:false});
}
national();
const refreshLabels=setupAtlas(map);
const group=L.markerClusterGroup({
  showCoverageOnHover:false,animate:false,removeOutsideVisibleBounds:true,
  maxClusterRadius:z=>z<6?50:z<7?76:z<9?64:48,
  iconCreateFunction(cluster){
    const n=cluster.getChildCount();
    const d=(mobile.matches?25:31)+(n>=100?13:n>=30?8:n>=10?4:0);
    const chosen=Array.from(state.filters).filter(k=>methods[k]);
    return L.divIcon({className:'group-marker',html:`<span class="cluster ${chosen.length===1?chosen[0]:''}">${format(n)}</span>`,iconSize:[d,d]});
  }
}).addTo(map);
const markers=new Map();
let originMarker,routeLayer,programmatic=false;
function move(callback){
  programmatic=true;
  try{callback()}finally{programmatic=false}
  $('#searchArea').hidden=true;
}
function frameResults(){
  move(()=>{
    map.invalidateSize({pan:false,animate:false});
    if(state.route)return map.fitBounds(state.route.points,{padding:[40,40],maxZoom:13,animate:false});
    if(state.area)return map.fitBounds(state.area,{animate:false});
    if(state.origin&&!state.term){
      const nearest=state.results.reduce((n,s)=>!n||s.km<n.km?s:n,null);
      if(!nearest)return map.setView(state.origin.point,11,{animate:false});
      const near=state.results.filter(s=>s.km<=Math.max(6,nearest.km*1.1));
      return map.fitBounds([state.origin.point,...near.map(s=>s.point)],{padding:[40,40],maxZoom:12,animate:false});
    }
    if(!state.results.length||(!state.term&&!state.favorites&&!state.filters.size))return national();
    map.fitBounds(state.results.map(s=>s.point),{padding:[43,43],maxZoom:14,animate:false});
  });
}
function pin(type){
  return L.divIcon({className:'marker',html:`<div class="map-pin ${type}">${icon(type)}</div>`,iconSize:[34,39],iconAnchor:[17,39]});
}
let prevMethods='';
function syncMarkers(){
  const types=Object.keys(methods).filter(t=>state.filters.has(t)).join(',');
  const changed=prevMethods!==types;
  const ids=new Set(state.results.map(s=>s.id));
  const removed=[],added=[];
  markers.forEach((m,id)=>{if(!ids.has(id)&&group.hasLayer(m))removed.push(m)});
  if(removed.length)group.removeLayers(removed);
  for(const s of state.results){
    const type=s.types.find(k=>state.filters.has(k))||s.types[0];
    let marker=markers.get(s.id);
    if(!marker){
      marker=L.marker(s.point,{title:s.nom,icon:pin(type),type,alt:s.nom});
      marker.on('click',()=>selectStation(s.id));
      marker.on('add',()=>marker.getElement()?.classList.toggle('picked',state.selected===s.id));
      markers.set(s.id,marker);
    }
    if(marker.options.type!==type){
      marker.options.type=type;
      marker.setIcon(pin(type));
    }
    if(!group.hasLayer(marker))added.push(marker);
  }
  if(added.length)group.addLayers(added);
  if(changed)group.refreshClusters();
  prevMethods=types;
  refreshLabels();
}

// Only documented programmes qualify. Self-service alone does not establish a pressure washer.
function stationTypes(s){
  const tags=s.osm_tags||{},services=s.services||[];
  const found=new Set((s.wash_types||[]).filter(k=>Object.hasOwn(methods,k)));
  if(s.kind==='contactless')found.add('contactless');
  if(services.includes('Rouleaux')||s.wash_type==='rouleaux_haute_pression'||[1003,1006].includes(s.id))found.add('rollers');
  if(services.includes('Haute pression')||s.wash_type==='haute_pression'||s.wash_type==='rouleaux_haute_pression'||
    s.id===1006||(tags.high_pressure_washer==='yes'&&tags.self_service==='yes'))found.add('pressure');
  if(s.detailing_verified&&s.detailing_source)found.add('hand');
  return [...found];
}
const departments=[
  '', 'Ain','Aisne','Allier','Alpes-de-Haute-Provence','Hautes-Alpes','Alpes-Maritimes','Ardèche','Ardennes','Ariège',
  'Aube','Aude','Aveyron','Bouches-du-Rhône','Calvados','Cantal','Charente','Charente-Maritime','Cher','Corrèze',
  'Corse','Côte-d’Or','Côtes-d’Armor','Creuse','Dordogne','Doubs','Drôme','Eure','Eure-et-Loir','Finistère',
  'Gard','Haute-Garonne','Gers','Gironde','Hérault','Ille-et-Vilaine','Indre','Indre-et-Loire','Isère','Jura',
  'Landes','Loir-et-Cher','Loire','Haute-Loire','Loire-Atlantique','Loiret','Lot','Lot-et-Garonne','Lozère','Maine-et-Loire',
  'Manche','Marne','Haute-Marne','Mayenne','Meurthe-et-Moselle','Meuse','Morbihan','Moselle','Nièvre','Nord',
  'Oise','Orne','Pas-de-Calais','Puy-de-Dôme','Pyrénées-Atlantiques','Hautes-Pyrénées','Pyrénées-Orientales','Bas-Rhin','Haut-Rhin','Rhône',
  'Haute-Saône','Saône-et-Loire','Sarthe','Savoie','Haute-Savoie','Paris','Seine-Maritime','Seine-et-Marne','Yvelines','Deux-Sèvres',
  'Somme','Tarn','Tarn-et-Garonne','Var','Vaucluse','Vendée','Vienne','Haute-Vienne','Vosges','Yonne',
  'Territoire de Belfort','Essonne','Hauts-de-Seine','Seine-Saint-Denis','Val-de-Marne','Val-d’Oise'
].map(clean);
const allCoordinates=[];
function register(raw,kind){
  const id=Number(raw.id),point=[Number(raw.latitude),Number(raw.longitude)];
  if(stations.has(id)||!Number.isFinite(id)||!point.every(Number.isFinite)||!raw.nom||!raw.adresse)return;
  const s={...raw,id,point,kind:raw.kind||kind,nom:decode(raw.nom),adresse:decode(raw.adresse).replace(/, France$/i,'')};
  allCoordinates.push(point);
  s.types=stationTypes(s);
  if(!s.types.length)return;
  s.services=s.services||[];
  s.precise=(s.google_maps_type==='fiche'||['osm','totalwash_official'].includes(s.position_source))&&
    !/à (revalider|confirmer|vérifier)/i.test(s.precision_position||'');
  s.facilities=Object.keys(equipment).filter(k=>s.services.some(label=>equipment[k][1].test(label)));
  s.postcode=s.adresse.match(/\b\d{5}\b/)?.[0]||'';
  s.city=clean(s.adresse.split(/\b\d{5}\b/).at(-1));
  s.key=clean([s.nom,s.adresse,s.brand,s.operator,...s.services,...s.types.map(k=>methods[k][1]),
    s.types.includes('contactless')?'robot sans brosse sans brosses':'',s.types.includes('pressure')?'lance':'',
    s.types.includes('hand')?'a la main':''].join(' '));
  stations.set(id,s);
}
function filterResults(filters){
  const types=Object.keys(methods).filter(k=>filters.has(k));
  const criteria=Object.keys(equipment).filter(k=>filters.has(k));
  const tokens=state.term.split(' ').filter(Boolean);
  const department=state.term?departments.indexOf(state.term):-1;
  return [...stations.values()].filter(s=>{
    if(state.favorites&&!favorites.has(s.id))return false;
    if(state.area&&!state.area.contains(s.point))return false;
    if(filters.has('precise')&&!s.precise||filters.has('total')&&s.network!=='totalwash')return false;
    if(types.length&&!types.some(t=>s.types.includes(t)))return false;
    if(!criteria.every(k=>s.facilities.includes(k)))return false;
    if(department>0?Number(s.postcode.slice(0,2))!==department:!tokens.every(t=>/^\d{2,5}$/.test(t)?s.postcode.startsWith(t):s.key.includes(t)))return false;
    return !state.route||state.route.distanceTo(...s.point)<=state.route.radius;
  });
}
const collator=new Intl.Collator('fr',{sensitivity:'base',numeric:true});
function update({frame=false,reset=true}={}){
  if(reset){state.limit=40;$('#list').scrollTop=0}
  const results=filterResults(state.filters);
  for(const s of results){
    s.km=state.route?state.route.distanceTo(...s.point):state.origin?map.distance(state.origin.point,s.point)/1000:Infinity;
    s.rank=state.term?(s.city===state.term||s.postcode===state.term?0:s.city.startsWith(state.term)?1:2):0;
  }
  results.sort((a,b)=>{
    if(state.sort==='smart'&&a.rank!==b.rank)return a.rank-b.rank;
    if(state.sort!=='name'&&a.km!==b.km)return a.km-b.km;
    if(state.sort==='smart'&&!state.origin&&!state.route){
      const score=s=>s.types.length*3+(s.types.includes('contactless')?3:0)+Number(s.precise);
      const d=score(b)-score(a);
      if(d)return d;
    }
    return collator.compare(a.nom,b.nom);
  });
  state.results=results;
  if(state.selected&&!results.some(s=>s.id===state.selected))hideStation();
  updateUI();
  renderList();
  syncMarkers();
  if(frame)frameResults();
}
function badges(s,full=false){
  return s.types.map(k=>`<span class="badge ${k}">${icon(k)} ${methods[k][full?1:0]}</span>`).join('');
}
function favAttributes(s){
  const on=favorites.has(s.id);
  return `aria-pressed="${on}" aria-label="${on?'Retirer des favoris':'Ajouter aux favoris'}"`;
}
function listItem(s){
  return `<article class="result ${s.id===state.selected?'selected':''}" data-id="${s.id}">
    <button class="result-name" data-show="${s.id}">${esc(s.nom)}${notes[s.id]?icon('note').replace('class="ico"','class="ico note-indicator"'):''}</button>
    <button class="icon-btn fav" data-fav="${s.id}" ${favAttributes(s)}>${icon('heart')}</button>
    <div class="place">${icon('pin')}<span>${esc(s.adresse)}</span></div>
    <div class="result-foot between">
      <div class="meta">${badges(s)}${Number.isFinite(s.km)?`<span class="distance">${distance(s.km)}${state.route?' du tracé':''}</span>`:''}</div>
      <button class="link" data-go="${s.id}">${icon('direction')} Itinéraire</button>
    </div>
  </article>`;
}
function renderList(){
  const results=state.results;
  $('#count').textContent=state.ready?(state.favorites?format(results.length)+' favori'+(results.length>1?'s':''):plural(results.length)):'Chargement…';
  let html=results.slice(0,state.limit).map(listItem).join('');
  if(results.length>state.limit)html+=`<button class="outline" id="more">Afficher plus (${format(results.length-state.limit)})</button>`;
  if(!results.length&&state.ready){
    const noFav=state.favorites&&!favorites.size;
    html=`<div class="empty">${icon(noFav?'heart':'search')}<h3>${noFav?'Aucun favori pour le moment':'Aucune station trouvée'}</h3>
      <p>${noFav?'Touche le cœur d’une station pour la retrouver ici.':'Essaie une autre ville ou élargis tes critères.'}</p>
      ${state.term&&!state.favorites?'<button class="link" id="nearTown">Chercher autour de cette ville</button>':''}
      <button class="link" id="reset">${noFav?'Explorer la carte':'Effacer les critères'}</button></div>`;
  }
  $('#list').innerHTML=html;
}
function updateUI(){
  $('#clear').hidden=!$('#query').value;
  $('#pageTitle').textContent=state.favorites?'Mes favoris':'Trouver une station';
  $('#favorites').setAttribute('aria-pressed',state.favorites);
  $('#explore').setAttribute('aria-pressed',!state.favorites);
  $('#favCount').textContent=favorites.size;
  $('#favCount').hidden=!favorites.size;
  $('#sort').value=state.sort;
  $$('.method').forEach(b=>b.setAttribute('aria-pressed',state.filters.has(b.dataset.method)));
  const selectedTypes=[...state.filters].filter(k=>methods[k]);
  $('#allTypes').textContent=selectedTypes.length?'Effacer':'Tous les types';
  $('#allTypes').disabled=!selectedTypes.length;
  const additional=[...state.filters].filter(k=>!methods[k]);
  $('#filterButton em').hidden=!additional.length;
  $('#filterButton em').textContent=additional.length;
  $('#filterButton').classList.toggle('selected',additional.length>0);
  const chips=additional.map(k=>[k,equipment[k]?.[0]||extra[k]]);
  if(state.area)chips.unshift(['area','Zone de la carte']);
  if(state.origin)chips.unshift(['origin',state.origin.label]);
  if(state.route)chips.unshift(['route','À '+state.route.radius+' km du trajet']);
  $('#active').hidden=!chips.length;
  $('#active').innerHTML=chips.map(([k,label])=>`<button class="chip" data-remove="${k}" aria-label="Retirer le filtre ${esc(label)}">${esc(label)} ${icon('x')}</button>`).join('');
}
function apply(){
  hideStation();
  update({frame:true});
}
function controls(){
  const entries=Object.entries(methods);
  $('#types').innerHTML=entries.map(([key,[label,title]])=>`<button class="method ${key}" title="${title}" data-method="${key}" aria-pressed="false">${art(key)}${label}${icon('check')}</button>`).join('');
  $('#guideList').innerHTML=entries.map(([key,[,title,desc]])=>`<div class="guide-item ${key}">${art(key)}<div><strong>${title}</strong><p>${desc}</p><button class="link" data-guide="${key}">Voir sur la carte</button></div></div>`).join('');
  $('#legendList').innerHTML=`<div class="row"><i class="dot"></i>Groupe de stations</div>`+entries.map(([key,[,label]])=>`<div class="row ${key}"><i class="dot"></i>${label}</div>`).join('');
  for(const [name,opts] of Object.entries({methods,equipment,extra})){
    $('#'+name).innerHTML=Object.entries(opts).map(([k,v])=>`<label><input type="checkbox" name="criteria" value="${k}">${Array.isArray(v)?v[0]:v}</label>`).join('');
  }
}
function draftFilters(){return new Set(new FormData($('#filtersForm')).getAll('criteria'))}
function previewFilters(){$('#apply').textContent='Voir '+plural(filterResults(draftFilters()).length)}
controls();
$('#filterButton').onclick=()=>{
  $$('#filtersForm input').forEach(el=>el.checked=state.filters.has(el.value));
  previewFilters();
  $('#filters').showModal();
  $('#filters').scrollTop=0;
};
$('#filtersForm').onchange=previewFilters;
$('#filtersForm').onsubmit=e=>{
  e.preventDefault();
  state.filters=draftFilters();
  $('#filters').close();
  apply();
};
$('#resetFilters').onclick=()=>{$('#filtersForm').reset();previewFilters()};
$('#types').onclick=e=>{
  const k=e.target.closest('button')?.dataset.method;
  if(!k)return;
  if(state.filters.has(k))state.filters.delete(k);else state.filters.add(k);
  apply();
};
$('#allTypes').onclick=()=>{Object.keys(methods).forEach(k=>state.filters.delete(k));apply()};
$('#active').onclick=e=>{
  const k=e.target.closest('button')?.dataset.remove;
  if(k==='route')return planner.clear();
  if(k==='origin')removeOrigin();
  if(k==='area')state.area=null;
  state.filters.delete(k);
  apply();
};
$('#guide').onclick=()=>$('#about').showModal();
$('#guideList').onclick=e=>{
  const k=e.target.closest('button')?.dataset.guide;
  if(!k)return;
  $('#about').close();
  state.filters=new Set([k]);state.favorites=false;
  apply();
};
$$('dialog').forEach(d=>d.addEventListener('click',e=>{
  if(e.target.closest('[data-close]'))d.close();
  if(e.target!==d)return;
  const r=d.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();
}));

function toggleFavorite(id){
  if(!state.ready)return;
  const wasFavorite=favorites.has(id);
  if(wasFavorite)favorites.delete(id);else favorites.add(id);
  const saved=persist('wash2-favorites',[...favorites]);
  // OSM points are loaded on demand, so retain their public data for the favorites view.
  const snapshots=[...favorites].map(i=>stations.get(i)).filter(s=>s?.kind==='osm');
  persist('wash2-osm-favorites',snapshots);
  if(state.favorites)update({reset:false});
  else{
    updateUI();
    const heart=$('[data-fav="'+id+'"]');
    if(heart){
      heart.setAttribute('aria-pressed',!wasFavorite);
      heart.setAttribute('aria-label',wasFavorite?'Ajouter aux favoris':'Retirer des favoris');
    }
  }
  if(state.selected===id)updateHeart(id);
  toast(saved?(wasFavorite?'Station retirée des favoris':'Station ajoutée aux favoris'):'Favori modifié pour cette session seulement.');
}
function updateHeart(id){
  $('#save').setAttribute('aria-pressed',favorites.has(id));
  $('#save').setAttribute('aria-label',favorites.has(id)?'Retirer des favoris':'Ajouter aux favoris');
}
function selectedURL(s){
  const url=new URL(location.pathname,location.origin);
  url.hash='station='+s.id;
  return url.href;
}
function clearHighlight(){
  markers.get(state.selected)?.getElement()?.classList.remove('picked');
  $$('.result.selected').forEach(el=>el.classList.remove('selected'));
}
function hideStation(){
  if(!state.selected)return;
  clearHighlight();
  state.selected=null;
  document.body.classList.remove('has-station');
  $('#station').hidden=true;
  if(location.hash.startsWith('#station='))history.replaceState(null,'',location.pathname+location.search);
  move(()=>map.invalidateSize({animate:false,pan:true}));
  if(mobile.matches&&map.getZoom()>=8)$('#searchArea').hidden=false;
}
function safeURLs(s){
  const hrefs=new Set([...(s.sources||[]),s.detailing_source,s.source_position]);
  return [...hrefs].filter(href=>typeof href==='string'&&/^https?:\/\//i.test(href)).map(href=>{
    try{
      const url=new URL(href);
      return `<a target="_blank" rel="noopener noreferrer" href="${esc(url.href)}">${esc(url.hostname.replace(/^www\./,''))}${icon('external')}</a>`;
    }catch{return ''}
  }).join('');
}
function selectStation(id){
  const s=stations.get(id);
  if(!s)return;
  $('#query').blur();
  setList(false);
  clearHighlight();
  state.selected=id;
  if(id<0&&location.hash.startsWith('#station='))history.replaceState(null,'',location.pathname+location.search);
  $('#station').hidden=false;
  document.body.classList.add('has-station');
  $('#detailName').textContent=s.nom;
  $('#address').textContent=s.adresse;
  $('#detailLabel').innerHTML=icon('pin')+(Number.isFinite(s.km)?distance(s.km)+(state.route?' du tracé':' à vol d’oiseau'):s.kind==='osm'?'OpenStreetMap':s.precise?'Position précise':'Position indicative');
  $('#badges').innerHTML=badges(s,true);
  $('#services').innerHTML=s.services.filter(t=>!['Haute pression','Rouleaux','Lavage à la main'].includes(t))
    .map(t=>`<span class="service">${icon('check')}${esc(t.replace('Lave tapis','Lave-tapis'))}</span>`).join('');
  const date=s.date_controle?s.date_controle.split('-').reverse().join('/'):'';
  const warning=/fermeture/i.test(s.verification_equipement||'');
  $('#warning').hidden=!warning;
  $('#warning').textContent=warning?'Fermeture signalée le '+date+'. Vérifie la réouverture avant de partir.':'';
  $('#sourceBody').innerHTML=[s.verification_equipement,s.note,s.precision_position,date?'Fiche vérifiée sur documents le '+date+'.':''].filter(Boolean)
    .map(t=>`<p>${esc(t)}</p>`).join('')+`<div class="source-links">${safeURLs(s)}</div>`;
  $('#sources').open=false;
  $('#maps').href=/^https?:\/\//.test(s.google_maps_url)?s.google_maps_url:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(s.nom+' '+s.adresse);
  $('#note').value=notes[id]||'';
  $('#notes').open=!!notes[id];
  $('#noteLabel').textContent=notes[id]?'Ma note':'Ajouter une note';
  $('#noteStatus').textContent='Privée, uniquement dans ce navigateur.';
  updateHeart(id);
  $('.detail-body').scrollTop=0;
  $('#legendList').hidden=true;
  $('#toggleLegend').setAttribute('aria-expanded','false');
  if(id>0)history.replaceState(null,'',selectedURL(s));
  const item=$('.result[data-id="'+id+'"]');
  item?.classList.add('selected');
  if(item&&!mobile.matches)item.scrollIntoView({block:'nearest'});
  move(()=>{
    map.invalidateSize({pan:false,animate:false});
    const z=Math.max(map.getZoom(),15);
    const size=map.getSize();
    const panel=$('#station').getBoundingClientRect();
    const pos=map.project(s.point,z);
    const target=mobile.matches?
      L.point(size.x/2,Math.max(58,(size.y-panel.height)/2+18)):
      size.x>panel.width+180?L.point((size.x+panel.width)/2,size.y/2):L.point(size.x/2,Math.max(55,(size.y-panel.height)/2));
    map.setView(map.unproject(pos.add(size.divideBy(2)).subtract(target),z),z,{animate:false});
  });
  markers.get(id)?.getElement()?.classList.add('picked');
}
$('#close').onclick=hideStation;
$('#save').onclick=()=>toggleFavorite(state.selected);
$('#go').onclick=()=>directions(stations.get(state.selected));
$('#note').oninput=e=>{
  const id=state.selected;
  if(e.target.value.trim())notes[id]=e.target.value;
  else delete notes[id];
  $('#noteStatus').textContent=persist('wash2-notes',notes)
    ?(notes[id]?'Note enregistrée dans ce navigateur.':'Note supprimée.')
    :'Enregistrement impossible dans ce navigateur.';
  $('#noteLabel').textContent=notes[id]?'Ma note':'Ajouter une note';
  const name=$('[data-show="'+id+'"]');
  if(name&&!name.querySelector('svg')&&notes[id])name.insertAdjacentHTML('beforeend',icon('note').replace('class="ico"','class="ico note-indicator"'));
  if(!notes[id])name?.querySelector('svg')?.remove();
};
$('#share').onclick=async()=>{
  const s=stations.get(state.selected);
  const url=s.id>0?selectedURL(s):$('#maps').href;
  if(navigator.share){
    try{await navigator.share({title:s.nom,url});return}
    catch(e){if(e.name==='AbortError')return}
  }
  try{await navigator.clipboard.writeText(url);toast('Lien copié')}
  catch{prompt('Copie ce lien pour partager la station',url)}
};
function directions(s){
  const dest=encodeURIComponent(s.point.join(','));
  const places=[
    ['Google Maps','https://www.google.com/maps/dir/?api=1&travelmode=driving&destination='+
      (s.precise?dest:encodeURIComponent(s.nom+' '+s.adresse))+(s.google_place_id?'&destination_place_id='+encodeURIComponent(s.google_place_id):'')],
    ['Waze','https://www.waze.com/ul?ll='+dest+'&navigate=yes'],
    ['Apple Plans','https://maps.apple.com/?daddr='+dest+'&dirflg=d']
  ];
  $('#dest').textContent=s.nom+(s.precise?'':' · Emplacement indicatif, vérifie l’accès.');
  $('#navApps').innerHTML=places.map(([name,url])=>`<a class="row" target="_blank" rel="noopener noreferrer" href="${esc(url)}"><b>${name[0]}</b>${name}${icon('external')}</a>`).join('');
  $('#directions').showModal();
}
function setList(open){
  const on=!!open&&mobile.matches;
  $('#results').classList.toggle('open',on);
  $('#expand').setAttribute('aria-expanded',on);
  $('#expand').innerHTML=on?icon('map')+' Carte':icon('list')+' Liste';
  $('.map-area').inert=on;
  if(!on&&mobile.matches)$('#list').scrollTop=0;
}
const isOpen=()=>$('#results').classList.contains('open');
$('.result-head').onclick=e=>{
  if(!e.target.closest('label'))setList(!isOpen());
};
let finger;
$('.result-head').addEventListener('touchstart',e=>finger=e.touches[0].clientY,{passive:true});
$('.result-head').addEventListener('touchend',e=>{
  const dy=e.changedTouches[0].clientY-finger;
  if(Math.abs(dy)>18){e.preventDefault();setList(dy<0)}
},{passive:false});
$('#list').onclick=e=>{
  const el=e.target.closest('button');
  if(!el)return;
  if(el.dataset.show)selectStation(+el.dataset.show);
  if(el.dataset.go)directions(stations.get(+el.dataset.go));
  if(el.dataset.fav)toggleFavorite(+el.dataset.fav);
  if(el.id==='more'){
    const offset=$('#list').scrollTop;state.limit+=40;renderList();$('#list').scrollTop=offset;
  }
  if(el.id==='reset')reset();
  if(el.id==='nearTown')findTown();
};
function setTerm(value){
  state.term=clean(value);
  $('#query').value=value;
}
function reset(favs=false){
  clearTimeout(searchTimer);
  $('#toast').hidden=true;
  state.favorites=favs;
  state.filters.clear();
  state.area=null;
  state.sort='smart';
  removeOrigin();
  setTerm('');
  setList(favs);
  if(state.route)planner.clear();else apply();
}
$('#home').onclick=e=>{e.preventDefault();reset()};
$('#favorites').onclick=()=>reset(!state.favorites);
$('#explore').onclick=()=>reset();
let searchTimer;
function search(){
  clearTimeout(searchTimer);
  state.area=null;
  setTerm($('#query').value);
  if(state.term&&state.origin?.town)removeOrigin();
  apply();
  setList(!!state.term);
}
$('#query').oninput=()=>{
  clearTimeout(searchTimer);
  searchTimer=setTimeout(search,170);
};
$('#query').onkeydown=e=>{
  if(e.key==='Enter'){
    e.preventDefault();search();$('#query').blur();
    if(state.results.length===1)selectStation(state.results[0].id);
    else if(state.results.length)setList(false);
    else if(state.term&&!state.favorites)findTown();
  }
};
$('#clear').onclick=()=>{setTerm('');search();$('#query').focus()};
document.addEventListener('keydown',e=>{
  if($('dialog[open]'))return;
  if(e.key==='Escape'){
    if(state.selected)hideStation();
    else if(isOpen())setList(false);
    else if(!$('#legendList').hidden)$('#toggleLegend').click();
  }
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.target.closest('input,textarea')){
    e.preventDefault();$('#query').focus();
  }
});
function removeOrigin(){
  originMarker?.remove();originMarker=null;
  state.origin=null;
  if(state.sort==='distance'&&!state.route)state.sort='smart';
}
function useOrigin(point,label,town=false){
  if(state.route)planner.clear();
  removeOrigin();
  setTerm('');
  state.area=null;
  state.origin={point,label,town};
  state.sort='distance';
  originMarker=L.marker(point,{icon:L.divIcon({className:'point',iconSize:[18,18]}),zIndexOffset:1000})
    .bindTooltip(esc(label)).addTo(map);
  apply();
  setList(false);
  if(state.results.length)toast('Station la plus proche à '+distance(state.results[0].km)+' à vol d’oiseau');
}
async function findTown(){
  const q=state.term;
  if(!q)return;
  toast('Recherche de la commune…');
  try{
    const response=await fetch('https://data.geopf.fr/geocodage/search?type=municipality&limit=1&q='+encodeURIComponent(q),{signal:AbortSignal.timeout(7000)});
    if(!response.ok)throw new Error();
    const f=(await response.json()).features?.[0];
    if(q!==state.term)return;
    if(!f)return toast('Commune introuvable. Essaie son code postal.');
    const [lon,lat]=f.geometry.coordinates;
    useOrigin([lat,lon],f.properties.city||f.properties.label||q,true);
  }catch{toast('Recherche de commune indisponible. Essaie un département.')}
}
function locate(){
  if(!navigator.geolocation){$('#sort').value=state.sort;return toast('Localisation indisponible. Recherche une ville.')}
  const busy=value=>{for(const el of [$('#locate'),$('#locateInput')])el.disabled=value};
  busy(true);toast('Localisation…');
  navigator.geolocation.getCurrentPosition(({coords})=>{
    busy(false);
    useOrigin([coords.latitude,coords.longitude],'Ma position');
  },e=>{
    busy(false);$('#sort').value=state.sort;
    toast(e.code===1?'Localisation refusée. Recherche une ville ou autorise la localisation.':'Position indisponible. Essaie un code postal.');
  },{timeout:8000,maximumAge:120000});
}
$('#locate').onclick=$('#locateInput').onclick=locate;
$('#sort').onchange=e=>{
  if(e.target.value==='distance'&&!state.origin&&!state.route)return locate();
  state.sort=e.target.value;update();
};
const planner=setupRoute({onChange(route){
  state.route=route;
  routeLayer?.remove();
  if(route){
    state.area=null;setTerm('');removeOrigin();
    state.sort='distance';
    routeLayer=L.layerGroup([
      L.polyline(route.points,{color:'white',weight:9,interactive:false}),
      L.polyline(route.points,{color:'#1463ed',weight:5,interactive:false})
    ]).addTo(map);
    setList(false);
  }else if(!state.origin)state.sort='smart';
  $('#plan span').textContent=route?distance(route.km):'Mon trajet';
  apply();
  if(route)toast(plural(state.results.length)+' à moins de '+route.radius+' km du tracé');
}});
$('#plan').onclick=planner.open;
$('#toggleLegend').onclick=()=>{
  const box=$('#legendList');
  box.hidden=!box.hidden;
  $('#toggleLegend').setAttribute('aria-expanded',!box.hidden);
};
$('#in').onclick=()=>map.zoomIn();
$('#out').onclick=()=>map.zoomOut();
$('#fit').onclick=()=>{hideStation();frameResults()};
$('#searchArea').onclick=()=>{
  hideStation();
  state.area=map.getBounds();
  setTerm('');
  $('#searchArea').hidden=true;
  update();
  if(!state.results.length)toast('Aucune station dans cette zone avec ces filtres.');
};
map.on('click',()=>{
  if(!$('#legendList').hidden)$('#toggleLegend').click();
  hideStation();
});
map.on('moveend',()=>{
  if(!programmatic&&state.ready&&!state.selected)$('#searchArea').hidden=false;
  scheduleCommunity();
});
mobile.onchange=()=>{
  setList(false);
  if(!state.selected)frameResults();
};
new ResizeObserver(()=>move(()=>map.invalidateSize({pan:true,animate:false}))).observe($('#map'));

// Local additions are limited to explicit pressure-washer + self-service tags, as in the original dataset.
let communityTimer,communityRequest;
function scheduleCommunity(){
  clearTimeout(communityTimer);
  if(!state.ready||map.getZoom()<8.5||state.favorites)return;
  if(Object.keys(methods).some(t=>state.filters.has(t))&&!state.filters.has('pressure'))return;
  communityTimer=setTimeout(loadCommunity,850);
}
async function loadCommunity(){
  const center=map.getCenter(),zoom=map.getZoom();
  const radius=zoom>=13?12000:zoom>=11?22000:40000;
  const lat=Math.round(center.lat*20)/20,lon=Math.round(center.lng*20)/20;
  const key=[radius,lat,lon].join(',');
  if(state.osmKeys.has(key))return;
  communityRequest?.abort();
  const controller=communityRequest=new AbortController();
  const filter='["self_service"="yes"]["high_pressure_washer"="yes"](around:'+key+');';
  const query='[out:json][timeout:16];(nwr["amenity"="car_wash"]'+filter+'nwr["amenity"="fuel"]["car_wash"="yes"]'+filter+');out center tags;';
  const timeout=setTimeout(()=>controller.abort(),19000);
  try{
    let data;
    for(const host of ['overpass-api.de','overpass.kumi.systems']){
      try{
        const r=await fetch('https://'+host+'/api/interpreter',{method:'POST',body:new URLSearchParams({data:query}),signal:controller.signal});
        if(r.ok){data=await r.json();break}
      }catch{if(controller.signal.aborted)return}
    }
    if(!Array.isArray(data?.elements))return;
    state.osmKeys.add(key);
    const before=stations.size;
    for(const el of data.elements.slice(0,500)){
      const t=el.tags||{},lat=el.lat??el.center?.lat,lon=el.lon??el.center?.lon;
      if(t.self_service!=='yes'||t.high_pressure_washer!=='yes'||['private','no'].includes(t.access))continue;
      if(!Number.isFinite(lat)||!Number.isFinite(lon)||!['node','way','relation'].includes(el.type)||!Number.isSafeInteger(el.id))continue;
      if(allCoordinates.some(p=>map.distance([lat,lon],p)<120))continue;
      register({
        id:-(10*el.id+({node:1,way:2,relation:3})[el.type]),nom:t.name||t.brand||t.operator||'Station de lavage',
        adresse:[t['addr:housenumber'],t['addr:street'],t['addr:postcode'],t['addr:city']].filter(Boolean).join(' ')||'Point OpenStreetMap',
        latitude:lat,longitude:lon,position_source:'osm',osm_tags:{self_service:'yes',high_pressure_washer:'yes'},
        precision_position:'Emplacement indiqué par la communauté OpenStreetMap.',
        verification_equipement:'Piste haute pression en libre-service déclarée sur OpenStreetMap. Disponibilité non vérifiée.',
        sources:['https://www.openstreetmap.org/'+el.type+'/'+el.id],
        google_maps_url:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(lat+','+lon)
      },'osm');
    }
    if(stations.size!==before)update({reset:false});
  }finally{clearTimeout(timeout)}
}
function openFromURL(){
  const id=Number(new URLSearchParams(location.hash.slice(1)).get('station'));
  if(!id)return hideStation();
  if(!stations.has(id))return toast('Cette fiche est introuvable.');
  if(!state.results.some(s=>s.id===id))reset();
  selectStation(id);
}
async function load(){
  const datasets=['stations.json','stations-autres.json','stations-totalwash.json'];
  const parts=await Promise.allSettled(datasets.map(async file=>{
    const response=await fetch(file,{cache:'no-cache'});
    if(!response.ok)throw new Error(file);
    const data=await response.json();
    if(!Array.isArray(data))throw new Error(file);
    return data;
  }));
  parts.forEach((result,index)=>{
    if(result.status==='fulfilled')result.value.forEach(row=>register(row,index?'other':'contactless'));
  });
  const snapshots=read('wash2-osm-favorites',[]);
  if(Array.isArray(snapshots))snapshots.filter(s=>s&&s.id<0&&favorites.has(s.id)).forEach(s=>register(s,'osm'));
  if(!stations.size){
    $('#count').textContent='Chargement impossible';
    $('#list').innerHTML='<div class="empty"><button class="link" id="retry">Réessayer</button></div>';
    $('#retry').onclick=load;
    return;
  }
  state.ready=true;
  update({frame:true});
  if(parts.some(r=>r.status==='rejected'))toast('Une partie des stations manque. Recharge la page pour réessayer.');
  openFromURL();
  scheduleCommunity();
}
window.addEventListener('hashchange',openFromURL);
load();
