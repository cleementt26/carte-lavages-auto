/* The map owns the displayed route. The dialog edits a draft until the user applies it. */
function setupRoute({ onChange }) {
  const dialog = document.getElementById('routeDialog');
  const get = selector => dialog.querySelector(selector);
  const form = get('form');
  const submit = get('[type="submit"]');
  const summary = get('#routeSummary');
  const range = get('#distanceRange');
  const locate = get('#routeLocate');
  const reset = get('#clearRoute');
  const places = new Map();
  let active = null;
  let draft = null;
  let pending = null;

  function status(text = '', error = false) {
    summary.textContent = text;
    summary.classList.toggle('error', error);
  }

  function cancel() {
    pending?.abort();
    pending = null;
    submit.disabled = locate.disabled = false;
  }

  function edit() {
    cancel();
    draft = null;
    status();
    submit.querySelector('span').textContent = 'Calculer le trajet';
  }

  function recap() {
    const { minutes, from, to, km } = draft;
    const time = minutes < 60 ? minutes + ' min' :
      Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0');
    const headline = document.createElement('strong');
    headline.textContent = km.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' km · ' + time;
    status();
    summary.append(headline, from + ' → ' + to);
    submit.querySelector('span').textContent = 'Voir les stations';
  }

  // A separate deadline lets an expired geocoder fall back without cancelling the trip.
  async function request(url, signal, timeout = 14000) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeout);
    try {
      if (signal.aborted) return null;
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (response.ok) return await response.json();
    } catch { /* Handled by the caller, including cancellation. */ }
    finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
    return null;
  }

  async function search(query, signal) {
    const key = query.toLowerCase();
    if (places.has(key)) return places.get(key);
    const data = await request('https://data.geopf.fr/geocodage/search?q=' +
      encodeURIComponent(query) + '&limit=5&autocomplete=1', signal);
    const list = (data?.features || []).map(({ properties: p, geometry }) => ({
      name: p.label || p.name || p.city,
      context: [p.postcode && !p.label?.includes(p.postcode) && p.postcode, p.context].filter(Boolean).join(' · '),
      lon: geometry?.coordinates?.[0], lat: geometry?.coordinates?.[1]
    })).filter(p => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (list.length) places.set(key, list);
    return list;
  }

  async function resolve(field, signal) {
    if (field.point) return field.point;
    const query = field.input.value.trim();
    if (!query) throw new Error('Renseigne ton départ et ton arrivée.');
    const [point] = await search(query, signal);
    if (point) return point;
    // Fallback on explicit submission only, never on a keystroke.
    const items = await request('https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=fr&limit=1&q=' +
      encodeURIComponent(query), signal);
    if (!items) throw new Error('La recherche d’adresses est indisponible. Réessaie dans un instant.');
    const lat = Number(items[0]?.lat), lon = Number(items[0]?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error('« ' + query + ' » introuvable. Essaie de préciser la ville ou le code postal.');
    }
    return { name: query, lat, lon };
  }

  function bindField(id) {
    const input = get('#' + id + 'Input');
    const list = get('#' + id + 'Suggestions');
    let timer, controller, items = [], index = -1;
    const field = { input, point: null, close, set };

    function close() {
      clearTimeout(timer);
      controller?.abort();
      list.hidden = true;
      list.replaceChildren();
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      index = -1;
    }

    function set(point, text = '') {
      close();
      field.point = point;
      input.value = point?.name || text;
    }

    input.addEventListener('input', () => {
      edit();
      close();
      field.point = null;
      const query = input.value.trim();
      if (query.length < 2) return;
      timer = setTimeout(async () => {
        controller = new AbortController();
        const { signal } = controller;
        const found = await search(query, signal);
        if (signal.aborted || !found.length || document.activeElement !== input) return;
        items = found;
        items.forEach((point, i) => {
          const choice = document.createElement('li');
          choice.id = list.id + '-' + i;
          choice.setAttribute('role', 'option');
          choice.setAttribute('aria-selected', 'false');
          choice.textContent = point.name;
          if (point.context) {
            const context = document.createElement('small');
            context.textContent = point.context;
            choice.append(context);
          }
          choice.addEventListener('mousedown', e => e.preventDefault());
          choice.addEventListener('click', () => { set(point); input.blur(); });
          list.append(choice);
        });
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        list.scrollIntoView({ block: 'nearest' });
      }, 280);
    });
    input.addEventListener('blur', () => {
      setTimeout(() => { if (document.activeElement !== input) close(); }, 150);
    });
    input.addEventListener('keydown', e => {
      if (list.hidden || e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      if (e.key === 'Enter' && index >= 0) { e.preventDefault(); set(items[index]); }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const count = items.length;
      index = e.key === 'ArrowDown' ? (index + 1) % count : (index <= 0 ? count - 1 : index - 1);
      [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === index)));
      input.setAttribute('aria-activedescendant', list.children[index].id);
      list.children[index].scrollIntoView({ block: 'nearest' });
    });
    return field;
  }

  const start = bindField('start');
  const end = bindField('end');

  get('#routeSwap').addEventListener('click', () => {
    edit();
    const point = start.point, text = start.input.value;
    start.set(end.point, end.input.value);
    end.set(point, text);
  });

  locate.addEventListener('click', () => {
    edit();
    if (!navigator.geolocation) return status('Localisation indisponible. Saisis une adresse de départ.', true);
    pending = new AbortController();
    const { signal } = pending;
    submit.disabled = locate.disabled = true;
    status('Localisation en cours…');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (signal.aborted) return;
      start.set({ name: 'Ma position', lat: coords.latitude, lon: coords.longitude });
      edit();
      if (!end.input.value) end.input.focus();
    }, () => {
      if (signal.aborted) return;
      cancel();
      status('Position inaccessible. Autorise la localisation ou saisis ton départ.', true);
    }, { timeout: 8000, maximumAge: 60000 });
  });

  // Group contiguous segments by bounding box to skip distant parts of a long trip.
  // Distances use the same local planar approximation as the original map.
  function makeDistance(points) {
    const blocks = [];
    const cache = new Map();
    for (let i = 0; i < points.length - 1; i += 48) {
      const last = Math.min(points.length - 1, i + 48);
      let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
      for (let j = i; j <= last; j++) {
        const [lat, lon] = points[j];
        south = Math.min(south, lat); north = Math.max(north, lat);
        west = Math.min(west, lon); east = Math.max(east, lon);
      }
      blocks.push({ first: i, last, south, north, west, east });
    }
    return (lat, lon) => {
      const key = lat + ',' + lon;
      if (cache.has(key)) return cache.get(key);
      const xScale = 111.32 * Math.cos(lat * Math.PI / 180), yScale = 110.574;
      let best = Infinity;
      for (const b of blocks) {
        const dx = Math.max(0, b.west - lon, lon - b.east) * xScale;
        const dy = Math.max(0, b.south - lat, lat - b.north) * yScale;
        if (dx * dx + dy * dy >= best) continue;
        for (let j = b.first; j < b.last; j++) {
          const a = points[j], z = points[j + 1];
          const x = (a[1] - lon) * xScale, y = (a[0] - lat) * yScale;
          const vx = (z[1] - a[1]) * xScale, vy = (z[0] - a[0]) * yScale;
          const length2 = vx * vx + vy * vy;
          const t = length2 ? Math.min(1, Math.max(0, -(x * vx + y * vy) / length2)) : 0;
          best = Math.min(best, (x + t * vx) ** 2 + (y + t * vy) ** 2);
        }
      }
      const result = Math.sqrt(best);
      cache.set(key, result);
      return result;
    };
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (pending) return;
    if (draft) {
      active = { ...draft, radius: Number(range.value) };
      dialog.close();
      onChange(active);
      return;
    }
    start.close();
    end.close();
    pending = new AbortController();
    const { signal } = pending;
    submit.disabled = locate.disabled = true;
    status('Recherche des adresses…');
    try {
      const a = await resolve(start, signal);
      if (signal.aborted) return;
      const b = await resolve(end, signal);
      if (signal.aborted) return;
      if (a.lat === b.lat && a.lon === b.lon) throw new Error('Choisis deux lieux différents.');
      start.set(a);
      end.set(b);
      status('Calcul de l’itinéraire…');
      const coords = [a, b].map(p => p.lon.toFixed(6) + ',' + p.lat.toFixed(6)).join(';');
      const data = await request('https://router.project-osrm.org/route/v1/driving/' + coords +
        '?alternatives=false&steps=false&overview=full&geometries=geojson', signal, 15000);
      if (signal.aborted) return;
      if (!data) throw new Error('Le calcul d’itinéraire est indisponible. Réessaie dans un instant.');
      const best = data.routes?.[0];
      if (!best?.geometry?.coordinates?.length || !best.distance) throw new Error('Aucun trajet trouvé. Vérifie les deux adresses.');
      const points = best.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
      draft = { points, km: best.distance / 1000, minutes: Math.max(1, Math.round(best.duration / 60)),
        from: a.name, to: b.name, distanceTo: makeDistance(points), start: a, end: b };
      recap();
      submit.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (!signal.aborted) status(error.message, true);
    } finally {
      if (!signal.aborted) cancel();
    }
  });

  function radiusLabel() {
    get('#distanceOutput').textContent = range.value + ' km';
    range.setAttribute('aria-valuetext', range.value + ' kilomètres');
  }

  function clear() {
    active = null;
    edit();
    start.set(null);
    end.set(null);
    range.value = '5';
    radiusLabel();
    dialog.close();
    onChange(null);
  }

  range.addEventListener('input', radiusLabel);
  reset.addEventListener('click', clear);
  get('#routeClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    cancel();
    start.close();
    end.close();
  });
  return {
    clear,
    open() {
      reset.hidden = !active;
      if (active) {
        start.set(active.start);
        end.set(active.end);
        range.value = active.radius;
        draft = active;
      }
      if (draft) recap();
      else edit();
      radiusLabel();
      dialog.showModal();
      dialog.scrollTop = 0;
    }
  };
}
