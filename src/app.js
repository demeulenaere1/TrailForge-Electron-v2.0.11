const $ = (x) => document.getElementById(x),
  uid = () => crypto.randomUUID();
let map,
  cfg,
  state,
  id,
  h = [],
  f = [],
  lines = [],
  marks = [],
  geom = [],
  ep = [],
  ev = [],
  ctx,
  poiCtx,
  timer,
  eTimer,
  filter = "all",
  lastPoiDiagnostics = null,
  profileWindowStart = 0,
  profileWindowSize = 0,
  profileDrag = null,
  profilePoiMarkers = [],
  elevationRequestToken = 0,
  deletingRouteId = null,
  tripView = null,
  tripDraft = null,
  tripSaveInProgress = false,
  tripPanel = null,
  tripProfileBreaks = [],
  tripProfileDistances = [],
  tripProfilePois = [],
  tripLoadToken = 0;
const fresh = () => ({
    version: 207,
    name: "New Hiking Route",
    description: "",
    region: "",
    category: "Day Hike",
    tags: [],
    favorite: false,
    completed: false,
    points: [],
    segments: [],
    waypoints: [],
    poiCache: {},
  }),
  P = (x) => state?.points.find((p) => p.id === x),
  toast = (t) => ($("toast").textContent = t),
  esc = (s) =>
    String(s || "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
async function init() {
  cfg = await tf.config();
  map = L.map("map", { keyboard: false }).setView(
    [cfg.defaultLatitude, cfg.defaultLongitude],
    cfg.defaultZoom,
  );
  L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    maxZoom: 17,
    attribution: "© OpenStreetMap; © OpenTopoMap",
  }).addTo(map);
  map.on("click", (e) => {
    hide();
    if (state) addPoint(e.latlng, "smart");
  });
  map.on("contextmenu", menu);
  setupTripUi();
  wire();
  empty();
  library();
}
function setupTripUi() {
  const routeList = $("routes");
  const section = document.createElement("section");
  section.id = "tripLibrary";
  section.innerHTML =
    '<h3>Groups</h3><div id="tripList"></div><div class="row"><button id="tripCreateGroup">Create group</button></div><div id="tripGroupForm" class="row" hidden><input id="tripGroupName" placeholder="Group name" aria-label="New group name"><button id="tripGroupSave">Create</button><button id="tripGroupCancel">Cancel</button></div>';
  routeList.before(section);
  tripPanel = document.createElement("div");
  tripPanel.id = "tripEditor";
  tripPanel.style.display = "none";
  $("routeEditor").after(tripPanel);
  $("tripCreateGroup").onclick = () => {
    $("tripGroupForm").hidden = false;
    $("tripCreateGroup").hidden = true;
    $("tripGroupName").focus();
  };
  $("tripGroupSave").onclick = createTripGroup;
  $("tripGroupCancel").onclick = () => {
    $("tripGroupForm").hidden = true;
    $("tripCreateGroup").hidden = false;
    $("tripGroupName").value = "";
  };
  $("tripGroupName").onkeydown = (event) => {
    if (event.key === "Enter") createTripGroup();
    if (event.key === "Escape") $("tripGroupCancel").click();
  };
}
async function createTripGroup() {
  const name = $("tripGroupName").value.trim();
  if (!name) {
    toast("Enter a group name");
    $("tripGroupName").focus();
    return;
  }
  $("tripGroupSave").disabled = true;
  let tripId;
  try {
    tripId = await tf.tripCreate({ name, routeIds: [] });
  } catch (e) {
    toast(`Could not create group: ${e.message}`);
    $("tripGroupSave").disabled = false;
    return;
  }
  $("tripGroupSave").disabled = false;
  $("tripGroupForm").hidden = true;
  $("tripCreateGroup").hidden = false;
  $("tripGroupName").value = "";
  await library();
  await openTrip(tripId);
}
function wire() {
  $("libraryToggle").onclick = toggle;
  $("libraryTab").onclick = toggle;
  $("new").onclick = newRoute;
  $("emptyNew").onclick = newRoute;
  $("emptyLibrary").onclick = () => {
    $("library").classList.contains("collapsed") && toggle();
  };
  $("print").onclick = report;
  $("gpx").onclick = () => exportFile("gpx");
  $("kml").onclick = () => exportFile("kml");
  $("earth").textContent = "Google Earth Pro";
  $("earth").onclick = openInEarth;
  const earthWebButton = document.createElement("button");
  earthWebButton.id = "earthWeb";
  earthWebButton.textContent = "Google Earth Web";
  $("earth").after(earthWebButton);
  earthWebButton.onclick = openInEarthWeb;
  $("search").onclick = search;
  $("placeSearch").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      search();
    }
  };
  $("libSearch").oninput = library;
  document.querySelectorAll("[data-filter]").forEach(
    (b) =>
      (b.onclick = () => {
        document
          .querySelectorAll("[data-filter]")
          .forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        filter = b.dataset.filter;
        library();
      }),
  );
  ["name", "region", "tags", "description"].forEach(
    (x) =>
      ($(x).oninput = () => {
        meta();
        autosave();
      }),
  );
  $("category").onchange = () => {
    meta();
    autosave();
  };
  $("favorite").onclick = () => {
    state.favorite = !state.favorite;
    showMeta();
    autosave();
  };
  $("completed").onclick = () => {
    state.completed = !state.completed;
    showMeta();
    autosave();
  };
  $("deleteRoute").onclick = delRoute;
  $("duplicate").onclick = dup;
  $("undo").onclick = undo;
  $("redo").onclick = redo;
  $("retry").onclick = () => {
    state.segments
      .filter((x) => x.status === "unresolved")
      .forEach((x) => (x.status = "pending"));
    render();
  };
  $("clear").onclick = () => {
    snap();
    state.points = [];
    state.segments = [];
    render();
    autosave();
  };
  $("manualHere").onclick = () => {
    addPoint(ctx, "manual");
    hide();
  };
  $("poiHere").onclick = addPoi;
  $("poiEdit").onclick = () => editPoi(poiCtx);
  $("poiConvert").onclick = () => convertPoi(poiCtx);
  $("poiDelete").onclick = () => deletePoi(poiCtx);
  $("refreshPois").onclick = discover;
  $("poiDiagnostics").onclick = () =>
    lastPoiDiagnostics
      ? tf.openPoiDiagnostics(lastPoiDiagnostics)
      : toast("Run Discover Nearby POIs first");
  $("roadbook").onclick = (e) => focusRoadbookPoi(e.target);
  $("roadbook").onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ")
      if (focusRoadbookPoi(e.target)) e.preventDefault();
  };
  $("profile").onclick = (e) => {
    const poi = profilePoiAt(e);
    if (poi) focusPoi(poi);
  };
  $("profile").onmousemove = (e) => {
    $("profile").style.cursor = profileDrag
      ? "grabbing"
      : profilePoiAt(e)
        ? "pointer"
        : "grab";
  };
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#menu") && !e.target.closest("#poiMenu")) hide();
  });
  setupProfilePanSlider();
}
function toggle() {
  let c = $("library").classList.toggle("collapsed");
  $("libraryTab").textContent = c ? "▶" : "◀";
  $("libraryToggle").textContent = (c ? "▶" : "◀") + " Library";
  setTimeout(() => map.invalidateSize(), 200);
}
function empty() {
  clearTimeout(timer);
  timer = null;
  closeTripView();
  state = null;
  id = null;
  clearElevationProfile();
  $("empty").style.display = "block";
  $("routeEditor").style.display = "none";
  clearMap();
}
async function newRoute() {
  await flushCurrentRoute();
  closeTripView();
  state = fresh();
  id = null;
  h = [];
  f = [];
  clearElevationProfile();
  $("empty").style.display = "none";
  $("routeEditor").style.display = "block";
  showMeta();
  render();
}
async function flushCurrentRoute() {
  if (!state || deletingRouteId !== null) return;
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  await save();
}
function closeTripView() {
  tripLoadToken++;
  tripView = null;
  tripProfileBreaks = [];
  tripProfileDistances = [];
  tripProfilePois = [];
  if (tripPanel) tripPanel.style.display = "none";
  $("profilePane").querySelector("b").textContent = "Elevation Profile";
}
function clearElevationProfile() {
  elevationRequestToken++;
  ep = [];
  ev = [];
  tripProfileBreaks = [];
  tripProfileDistances = [];
  tripProfilePois = [];
  profileWindowStart = 0;
  profileWindowSize = 0;
  profileDrag = null;
  $("gain").textContent = "--";
  $("loss").textContent = "--";
  profile();
}
function menu(e) {
  if (!state) return;
  L.DomEvent.preventDefault(e.originalEvent);
  ctx = e.latlng;
  $("poiName").value = "";
  $("poiType").selectedIndex = 0;
  let m = $("menu");
  m.style.left = e.originalEvent.clientX + "px";
  m.style.top = e.originalEvent.clientY + "px";
  m.style.display = "block";
}
function hide() {
  $("menu").style.display = "none";
  $("poiMenu").style.display = "none";
}
function addPoi() {
  const candidates = routePlacements(ctx);
  let placement = candidates[0] || null;
  if (placement) {
    const alternatives = candidates
      .filter((candidate) => candidate.offset <= placement.offset + 15)
      .filter(
        (candidate, index, matches) =>
          matches.findIndex(
            (match) =>
              Math.abs(match.routeDistance - candidate.routeDistance) <= 15,
          ) === index,
      );
    if (alternatives.length > 1) {
      const options = alternatives
        .map(
          (candidate, index) =>
            `${index + 1}. Leg ${candidate.segmentIndex + 1} · ${(
              candidate.routeDistance / 1609.344
            ).toFixed(1)} mi`,
        )
        .join("\n");
      const choice = prompt(
        `This location matches multiple route visits. Choose the intended leg:\n${options}`,
        "1",
      );
      if (choice === null) return;
      const selectedIndex = Number(choice) - 1;
      if (
        !Number.isInteger(selectedIndex) ||
        selectedIndex < 0 ||
        selectedIndex >= alternatives.length
      ) {
        toast("Enter a valid visit number to add this POI");
        return;
      }
      placement = alternatives[selectedIndex];
    }
  }
  snap();
  state.waypoints.push({
    id: uid(),
    lat: ctx.lat,
    lng: ctx.lng,
    name: $("poiName").value.trim() || $("poiType").value,
    type: $("poiType").value,
    automatic: false,
    ...(placement
      ? {
          routePosition: {
            segmentId: placement.segmentId,
            fraction: placement.fraction,
          },
        }
      : {}),
  });
  hide();
  render();
  autosave();
}
function routePlacements(ll, segments = state.segments) {
  let routeOffset = 0;
  const candidates = [];
  segments.forEach((segment, segmentIndex) => {
    const geometry = segment.geometry || [];
    const segmentLength = lineDist(geometry);
    let segmentOffset = 0;
    if (segmentLength > 0 && geometry.length) {
      candidates.push({
        segmentId: segment.id,
        segmentIndex,
        fraction: 0,
        routeDistance: routeOffset,
        offset: dist([ll.lat, ll.lng], geometry[0]),
      });
    }
    for (let i = 1; i < geometry.length; i++) {
      const a = geometry[i - 1],
        b = geometry[i],
        latScale = 111320,
        lngScale = 111320 * Math.cos((ll.lat * Math.PI) / 180),
        ax = (a[1] - ll.lng) * lngScale,
        ay = (a[0] - ll.lat) * latScale,
        bx = (b[1] - ll.lng) * lngScale,
        by = (b[0] - ll.lat) * latScale,
        dx = bx - ax,
        dy = by - ay,
        t = clamp(-(ax * dx + ay * dy) / (dx * dx + dy * dy || 1), 0, 1),
        point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        offset = dist([ll.lat, ll.lng], point),
        along = segmentOffset + dist(a, point);
      if (segmentLength > 0) {
        candidates.push({
          segmentId: segment.id,
          segmentIndex,
          fraction: clamp(along / segmentLength, 0, 1),
          routeDistance: routeOffset + along,
          offset,
        });
      }
      segmentOffset += dist(a, b);
      if (segmentLength > 0) {
        candidates.push({
          segmentId: segment.id,
          segmentIndex,
          fraction: clamp(segmentOffset / segmentLength, 0, 1),
          routeDistance: routeOffset + segmentOffset,
          offset: dist([ll.lat, ll.lng], b),
        });
      }
    }
    routeOffset += segmentLength;
  });
  return distinctRouteVisits(candidates).sort(
    (a, b) => a.offset - b.offset || a.routeDistance - b.routeDistance,
  );
}
function distinctRouteVisits(candidates) {
  const ordered = candidates
    .slice()
    .sort((a, b) => a.routeDistance - b.routeDistance);
  const unique = [];
  let visitStart = -Infinity;
  for (const candidate of ordered) {
    const previous = unique.at(-1);
    if (previous && candidate.routeDistance - visitStart <= 15) {
      if (candidate.offset < previous.offset)
        unique[unique.length - 1] = candidate;
      continue;
    }
    unique.push(candidate);
    visitStart = candidate.routeDistance;
  }

  const minima = [];
  for (let start = 0; start < unique.length; ) {
    let end = start,
      closest = unique[start],
      closestIndex = start;
    while (
      end + 1 < unique.length &&
      Math.abs(unique[end + 1].offset - unique[start].offset) <= 3
    ) {
      end++;
      if (unique[end].offset < closest.offset) {
        closest = unique[end];
        closestIndex = end;
      }
    }
    const before = start ? unique[start - 1].offset : Infinity,
      after = end + 1 < unique.length ? unique[end + 1].offset : Infinity;
    if (closest.offset <= before && closest.offset <= after)
      minima.push({ placement: closest, index: closestIndex });
    start = end + 1;
  }

  const visits = [];
  for (const candidate of minima) {
    const previous = visits.at(-1);
    if (previous) {
      const gap =
        candidate.placement.routeDistance - previous.placement.routeDistance;
      let ridge = Math.max(
        previous.placement.offset,
        candidate.placement.offset,
      );
      for (let i = previous.index + 1; i < candidate.index; i++)
        ridge = Math.max(ridge, unique[i].offset);
      if (
        gap < 1609.344 ||
        ridge -
          Math.max(previous.placement.offset, candidate.placement.offset) <
          15
      ) {
        if (candidate.placement.offset < previous.placement.offset)
          visits[visits.length - 1] = candidate;
        continue;
      }
    }
    visits.push(candidate);
  }
  return visits.map((visit) => visit.placement);
}
function addPoint(ll, policy) {
  snap();
  let p = { id: uid(), lat: ll.lat, lng: ll.lng };
  if (state.points.length) {
    let a = state.points.at(-1),
      m = policy === "manual";
    state.segments.push({
      id: uid(),
      fromId: a.id,
      toId: p.id,
      policy,
      status: m ? "complete" : "pending",
      resolvedMode: m ? "manual" : null,
      geometry: [
        [a.lat, a.lng],
        [p.lat, p.lng],
      ],
    });
  }
  state.points.push(p);
  render();
  autosave();
}
function snap() {
  h.push(JSON.stringify(state));
  if (h.length > 60) h.shift();
  f = [];
}
function clearMap() {
  [...lines, ...marks].forEach((x) => map.removeLayer(x));
  lines = [];
  marks = [];
  geom = [];
}
async function render() {
  clearMap();
  state.points.forEach((p) => {
    let m = L.marker([p.lat, p.lng], { draggable: true }).addTo(map);
    m.on("dragend", () => {
      snap();
      let q = m.getLatLng();
      p.lat = q.lat;
      p.lng = q.lng;
      state.segments
        .filter((s) => s.fromId === p.id || s.toId === p.id)
        .forEach(reset);
      render();
      autosave();
    });
    m.on("click", (e) => {
      L.DomEvent.stopPropagation(e);
      removePoint(p.id);
    });
    marks.push(m);
  });
  state.waypoints.forEach((w) => {
    let m = L.marker([w.lat, w.lng], {
      icon: L.divIcon({ className: "poiLabel", html: esc(w.name) }),
    }).addTo(map);
    m.on("contextmenu", (e) => {
      L.DomEvent.preventDefault(e.originalEvent);
      poiCtx = w.id;
      let z = $("poiMenu");
      z.style.left = e.originalEvent.clientX + "px";
      z.style.top = e.originalEvent.clientY + "px";
      z.style.display = "block";
    });
    marks.push(m);
  });
  draw();
  combine();
  await resolve();
  draw();
  combine();
  poiList();
  roadbook();
}
function reset(s) {
  let a = P(s.fromId),
    b = P(s.toId);
  s.geometry = [
    [a.lat, a.lng],
    [b.lat, b.lng],
  ];
  s.status = s.policy === "manual" ? "complete" : "pending";
  s.resolvedMode = s.policy === "manual" ? "manual" : null;
}
function routeGeometryWithEndpoints(geometry, start, end) {
  if (
    !Array.isArray(geometry) ||
    geometry.length < 2 ||
    !geometry.every(
      (point) =>
        Array.isArray(point) &&
        Number.isFinite(+point[0]) &&
        Number.isFinite(+point[1]),
    )
  )
    return null;
  const maximumSnap =
      cfg?.smartRouting?.maximumEndpointSnapMeters ?? 35,
    startGap = dist(start, geometry[0]),
    endGap = dist(end, geometry.at(-1));
  if (endGap > maximumSnap) return null;

  const connected = geometry.map((point) => [+point[0], +point[1]]);
  if (startGap > 0.5) connected.unshift(start);
  else connected[0] = start;
  if (dist(end, connected.at(-1)) > 0.5) connected.push(end);
  else connected[connected.length - 1] = end;
  return connected;
}
function segmentGeometry(segment) {
  const geometry = segment.geometry || [];
  if (segment.resolvedMode !== "trail") return geometry;
  const start = P(segment.fromId),
    end = P(segment.toId);
  if (!start || !end) return geometry;
  return (
    routeGeometryWithEndpoints(
      geometry,
      [start.lat, start.lng],
      [end.lat, end.lng],
    ) || geometry
  );
}
function appendGeometry(target, points) {
  let start = 0;
  const previous = target.at(-1),
    first = points[0];
  if (
    previous &&
    first &&
    previous[0] === first[0] &&
    previous[1] === first[1]
  )
    start = 1;
  target.push(...points.slice(start));
}
function removePoint(pid) {
  snap();
  let i = state.points.findIndex((p) => p.id === pid),
    a = state.points[i - 1],
    b = state.points[i + 1];
  state.segments = state.segments.filter(
    (s) => s.fromId !== pid && s.toId !== pid,
  );
  state.points.splice(i, 1);
  if (a && b)
    state.segments.splice(i - 1, 0, {
      id: uid(),
      fromId: a.id,
      toId: b.id,
      policy: "smart",
      status: "pending",
      geometry: [
        [a.lat, a.lng],
        [b.lat, b.lng],
      ],
    });
  render();
  autosave();
}
async function resolve() {
  const pendingSegments = state.segments.filter((x) => x.status === "pending");
  if (!pendingSegments.length) return;

  for (let s of pendingSegments) {
    let a = P(s.fromId),
      b = P(s.toId);
    if (s.policy === "manual") {
      reset(s);
      continue;
    }
    s.status = "routing";
    let r = await tf.route([
      [a.lng, a.lat],
      [b.lng, b.lat],
    ]);
    if (!r.ok) {
      s.status = r.kind === "no-route" ? "complete" : "unresolved";
      s.resolvedMode = r.kind === "no-route" ? "manual" : null;
      toast(r.message || "Automatic routing failed");
      continue;
    }
    let g = (r.data.features?.[0]?.geometry?.coordinates || []).map((x) => [
        x[1],
        x[0],
      ]),
      connected = routeGeometryWithEndpoints(
        g,
        [a.lat, a.lng],
        [b.lat, b.lng],
      );
    if (!connected) {
      s.status = "complete";
      s.resolvedMode = "manual";
      toast("No usable trail route was returned; using an off-trail segment");
    } else {
      s.geometry = connected;
      s.status = "complete";
      s.resolvedMode = "trail";
    }
  }
  autosave();
}
function draw() {
  lines.forEach((x) => map.removeLayer(x));
  lines = [];
  state.segments.forEach((s) => {
    let bad = ["pending", "routing", "unresolved"].includes(s.status),
      man = s.resolvedMode === "manual",
      geometry = segmentGeometry(s);
    lines.push(
      L.polyline(geometry, {
        color: bad ? "#d28a00" : man ? "#7d3fb2" : "#e65c2f",
        weight: bad || man ? 3 : 5,
        dashArray: bad ? "2 7" : man ? "7 7" : null,
      }).addTo(map),
    );
  });
}
function combine() {
  geom = [];
  state.segments.forEach((s) => {
    appendGeometry(geom, segmentGeometry(s));
  });
  let d = lineDist(geom);
  state.distance_m = d;
  $("distance").textContent = (d / 1609.344).toFixed(2) + " mi";
  $("summary").textContent =
    `${state.segments.filter((s) => s.resolvedMode === "trail").length} routed · ${state.segments.filter((s) => s.resolvedMode === "manual").length} off-trail`;
  clearTimeout(eTimer);
  if (geom.length > 1) eTimer = setTimeout(elevation, 600);
}
function dist(a, b) {
  const R = 6371000,
    r = (x) => (x * Math.PI) / 180,
    d1 = r(b[0] - a[0]),
    d2 = r(b[1] - a[1]);
  return (
    2 *
    R *
    Math.asin(
      Math.sqrt(
        Math.sin(d1 / 2) ** 2 +
          Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(d2 / 2) ** 2,
      ),
    )
  );
}
function lineDist(g) {
  let d = 0;
  for (let i = 1; i < g.length; i++) d += dist(g[i - 1], g[i]);
  return d;
}
function dense(g, sp) {
  if (!g.length) return [];
  let o = [g[0]];
  for (let i = 1; i < g.length; i++) {
    let a = g[i - 1],
      b = g[i],
      n = Math.max(1, Math.ceil(dist(a, b) / sp));
    for (let j = 1; j <= n; j++)
      o.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  return o;
}
async function elevation() {
  const requestToken = ++elevationRequestToken;
  const routeState = state;
  const routeGeometry = geom;
  try {
    let x = dense(geom, cfg.elevation.sampleSpacingMeters);
    const samples =
      x.length <= cfg.elevation.maximumSamples
        ? x
        : Array.from(
            { length: cfg.elevation.maximumSamples },
            (_, i) =>
              x[
                Math.round(
                  (i * (x.length - 1)) / (cfg.elevation.maximumSamples - 1),
                )
              ],
          );
    let d = await tf.elevation(samples);
    if (
      requestToken !== elevationRequestToken ||
      state !== routeState ||
      geom !== routeGeometry
    )
      return;
    ep = samples;
    ev = d.results.map((x) => +x.elevation);
    resetProfileWindow();
    let up = 0,
      dn = 0;
    for (let i = 1; i < ev.length; i++) {
      let v = ev[i] - ev[i - 1];
      if (v > 2) up += v;
      if (v < -2) dn -= v;
    }
    state.gain_m = up;
    $("gain").textContent = Math.round(up * 3.28084) + " ft";
    $("loss").textContent = Math.round(dn * 3.28084) + " ft";
    profile();
    roadbook();
    autosave();
  } catch {
    if (requestToken === elevationRequestToken && state === routeState)
      toast("Elevation unavailable");
  }
}
function poiSymbol(type) {
  return type === "Pass"
    ? "▲"
    : type === "Lake"
      ? "●"
      : type === "Summit"
        ? "◆"
        : type === "Camp"
          ? "■"
          : type === "Water"
            ? "●"
            : "•";
}
function focusPoi(poi) {
  map.setView([poi.lat, poi.lng], 15);
  toast(`${poi.name} · ${poi.type}`);
}
function focusRoadbookPoi(target) {
  const row = target.closest(".road[data-poi-id]");
  if (!row || !state) return false;
  const poi = state.waypoints.find((waypoint) => waypoint.id === row.dataset.poiId);
  if (!poi) return false;
  focusPoi(poi);
  return true;
}
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
function getProfileWindow() {
  const total = ev.length;
  if (total < 2) return { start: 0, end: 0, size: 0 };
  const size = profileWindowSize || total;
  const boundedSize = clamp(size, 2, total);
  const start = clamp(profileWindowStart, 0, total - boundedSize);
  return { start, end: start + boundedSize - 1, size: boundedSize };
}
function setupProfilePanSlider() {
  const pane = $("profilePane");
  const canvas = $("profile");
  const hint = document.createElement("small");
  hint.textContent = "Mouse wheel: zoom · Drag chart or slider: pan left/right";

  const slider = document.createElement("input");
  slider.id = "profilePan";
  slider.type = "range";
  slider.min = "0";
  slider.max = "0";
  slider.value = "0";
  slider.disabled = true;
  slider.setAttribute("aria-label", "Pan elevation profile left or right");
  slider.title = "Slide left or right to pan the zoomed elevation profile";
  slider.style.width = "100%";
  slider.style.height = "16px";
  slider.style.margin = "0";
  slider.style.padding = "0";
  slider.style.accentColor = "#256c4a";

  pane.style.display = "grid";
  pane.style.gridTemplateRows = "auto minmax(0, 1fr) auto 16px";
  pane.style.gap = "1px";
  canvas.style.height = "100%";
  canvas.style.minHeight = "0";
  canvas.style.touchAction = "none";
  canvas.style.cursor = "grab";
  hint.style.fontSize = "10px";
  hint.style.lineHeight = "12px";
  pane.append(hint, slider);

  slider.oninput = () => {
    profileWindowSize = getProfileWindow().size;
    profileWindowStart = Number(slider.value);
    profile();
  };
}
function syncProfilePanSlider(start, size) {
  const slider = $("profilePan");
  if (!slider) return;

  const maxStart = Math.max(0, ev.length - size);
  slider.max = String(maxStart);
  slider.value = String(clamp(start, 0, maxStart));
  slider.disabled = maxStart === 0;
}
function resetProfileWindow() {
  profileWindowStart = 0;
  profileWindowSize = ev.length || 0;
}
function profile() {
  let c = $("profile"),
    x = c.getContext("2d"),
    d = devicePixelRatio || 1,
    w = c.clientWidth,
    h = c.clientHeight;
  const pixelWidth = Math.round(w * d);
  const pixelHeight = Math.round(h * d);
  if (c.width !== pixelWidth) c.width = pixelWidth;
  if (c.height !== pixelHeight) c.height = pixelHeight;
  x.setTransform(d, 0, 0, d, 0, 0);
  x.clearRect(0, 0, w, h);
  if (ev.length < 2) {
    profilePoiMarkers = [];
    syncProfilePanSlider(0, 0);
    return;
  }
  const { start, end, size } = getProfileWindow();
  syncProfilePanSlider(start, size);
  const visible = ev.slice(start, end + 1);
  const lo = Math.min(...visible),
    hi = Math.max(...visible),
    range = hi - lo || 1,
    padTop = 28,
    padBottom = 10;
  const tripDistanceSpan =
    tripView && tripProfileDistances.length === ev.length
      ? tripProfileDistances[end] - tripProfileDistances[start]
      : 0;
  const plotX = (index) =>
    tripDistanceSpan > 0
      ? ((tripProfileDistances[index] - tripProfileDistances[start]) /
          tripDistanceSpan) *
        w
      : ((index - start) / Math.max(1, size - 1)) * w;
  const plotY = (value) =>
    h - padBottom - ((value - lo) / range) * (h - padTop - padBottom);
  const baseline = tripView ? h - padBottom : h;
  const profileSegments = [];
  let segmentStart = start;
  if (tripView) {
    tripProfileBreaks.forEach(({ index }) => {
      profileSegments.push([segmentStart, Math.min(end, index - 1)]);
      segmentStart = index;
    });
  }
  profileSegments.push([segmentStart, end]);
  profileSegments.forEach(([first, last]) => {
    first = Math.max(start, first);
    if (first > last) return;
    x.beginPath();
    for (let index = first; index <= last; index++) {
      const px = plotX(index);
      const py = plotY(ev[index]);
      index === first ? x.moveTo(px, py) : x.lineTo(px, py);
    }
    x.lineTo(plotX(last), baseline);
    x.lineTo(plotX(first), baseline);
    x.closePath();
    x.fillStyle = "#c8ddc9";
    x.fill();
    x.beginPath();
    for (let index = first; index <= last; index++) {
      const px = plotX(index);
      const py = plotY(ev[index]);
      index === first ? x.moveTo(px, py) : x.lineTo(px, py);
    }
    x.strokeStyle = "#256c4a";
    x.lineWidth = 2;
    x.stroke();
  });
  if (tripView && tripProfileBreaks.length) {
    x.save();
    x.setLineDash([3, 3]);
    x.strokeStyle = "#6b7b71";
    x.fillStyle = "#53645a";
    x.font = "10px Segoe UI";
    tripProfileBreaks.forEach(({ index, label }) => {
      if (index < start || index > end) return;
      const px = plotX(index);
      x.beginPath();
      x.moveTo(px, padTop);
      x.lineTo(px, h - padBottom);
      x.stroke();
      x.fillText(label, clamp(px + 3, 3, Math.max(3, w - 35)), 10);
    });
    x.restore();
  }
  x.font = "10px Segoe UI";
  const chartPois = tripView ? tripProfilePois : waypointsByProfileOrder();
  const visiblePois = chartPois
    .map((poi) => {
      const index = poi.index ?? 0;
      if (index < start || index > end) return null;

      return {
        poi,
        x: plotX(index),
        y:
          h -
          padBottom -
          ((poi.elevation - lo) / range) * (h - padTop - padBottom),
        label: `${poi.tripDay ? `D${poi.tripDay} · ` : ""}${poiSymbol(poi.type)} ${poi.name || poi.type || "POI"}`,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.x - b.x);
  profilePoiMarkers = visiblePois;

  visiblePois.forEach(({ poi, x: px, y: py }) => {
    x.fillStyle = poi.automatic ? "#d28a00" : "#e65c2f";
    x.beginPath();
    x.arc(px, py, 4, 0, Math.PI * 2);
    x.fill();
  });

  const labelLanes = [12, 24, 36, 48].flatMap((offset) => [
    { y: offset, baseline: "bottom" },
    { y: h - offset, baseline: "top" },
  ]);
  const occupiedLanes = labelLanes.map(() => []);
  const maxTextWidth = Math.max(0, w - 8);

  visiblePois.forEach((poi, index) => {
    const textWidth = Math.min(x.measureText(poi.label).width, maxTextWidth);
    const maxLabelX = Math.max(4, w - textWidth - 4);
    const preferredX = clamp(poi.x - textWidth / 2, 4, maxLabelX);
    const positions = [];

    for (let offset = 0; offset <= w; offset += 8) {
      positions.push(clamp(preferredX + offset, 4, maxLabelX));
      if (offset) positions.push(clamp(preferredX - offset, 4, maxLabelX));
    }

    const laneOrder =
      index % 2 === 0
        ? [0, 1, 2, 3, 4, 5, 6, 7]
        : [1, 0, 3, 2, 5, 4, 7, 6];
    let placement = null;

    for (const laneIndex of laneOrder) {
      for (const labelX of positions) {
        const labelRight = labelX + textWidth;
        const hasOverlap = occupiedLanes[laneIndex].some(
          ([left, right]) => labelX < right + 4 && labelRight + 4 > left,
        );
        if (hasOverlap) continue;

        occupiedLanes[laneIndex].push([labelX, labelRight]);
        placement = { lane: labelLanes[laneIndex], x: labelX };
        break;
      }
      if (placement) break;
    }

    if (!placement) return;

    const anchorX = clamp(poi.x, placement.x, placement.x + textWidth);
    const connectorY =
      placement.lane.baseline === "bottom"
        ? placement.lane.y + 2
        : placement.lane.y - 2;
    x.strokeStyle = "#173c2c";
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(poi.x, poi.y);
    x.lineTo(anchorX, connectorY);
    x.stroke();

    x.fillStyle = "#173c2c";
    x.textBaseline = placement.lane.baseline;
    x.fillText(poi.label, placement.x, placement.lane.y, maxTextWidth);
  });
  c.onwheel = (e) => {
    if (ev.length < 2) return;
    e.preventDefault();
    const total = ev.length;
    const current = getProfileWindow();
    const zoomFactor = e.deltaY < 0 ? 0.82 : 1.18;
    const nextSize = clamp(
      Math.round(current.size * zoomFactor),
      2,
      total,
    );
    const xRatio = clamp(e.offsetX / c.clientWidth, 0, 1);
    const anchor = current.start + xRatio * (current.size - 1);
    const nextStart = clamp(
      Math.round(anchor - xRatio * (nextSize - 1)),
      0,
      total - nextSize,
    );
    profileWindowStart = nextStart;
    profileWindowSize = nextSize;
    profile();
  };
  c.onpointerdown = (e) => {
    if (ev.length < 2) return;
    profileDrag = {
      x: e.clientX,
      start: profileWindowStart,
      size: getProfileWindow().size,
    };
    c.setPointerCapture?.(e.pointerId);
    c.style.cursor = "grabbing";
  };
  c.onpointermove = (e) => {
    if (!profileDrag || ev.length < 2) return;
    const dx = e.clientX - profileDrag.x;
    const shift = Math.round((dx / c.clientWidth) * profileDrag.size);
    const total = ev.length;
    const maxStart = total - profileDrag.size;
    profileWindowStart = clamp(profileDrag.start - shift, 0, maxStart);
    profileWindowSize = profileDrag.size;
    profile();
  };
  const endPan = () => {
    profileDrag = null;
    c.style.cursor = "grab";
  };
  c.onpointerup = endPan;
  c.onpointercancel = endPan;
  c.onlostpointercapture = endPan;
}
function profilePoiAt(e) {
  if ((!tripView && !state?.waypoints?.length) || !ev.length) return null;
  let r = $("profile").getBoundingClientRect(),
    mx = e.clientX - r.left,
    best = null,
    bd = 14;
  for (const marker of profilePoiMarkers) {
    const d = Math.abs(marker.x - mx);
    if (d < bd) {
      best = marker.poi;
      bd = d;
    }
  }
  return best;
}
function nearest(w) {
  if (w.routePosition) {
    const segmentIndex = state.segments.findIndex(
      (segment) => segment.id === w.routePosition.segmentId,
    );
    if (segmentIndex >= 0) {
      let distance = 0;
      for (let i = 0; i < segmentIndex; i++)
        distance += lineDist(state.segments[i].geometry || []);
      const segmentLength = lineDist(
        state.segments[segmentIndex].geometry || [],
      );
      distance += clamp(w.routePosition.fraction, 0, 1) * segmentLength;
      const routeLength = lineDist(geom),
        profileLength = lineDist(ep),
        target = routeLength ? (distance / routeLength) * profileLength : 0;
      let profileDistance = 0,
        index = 0;
      for (let i = 1; i < ep.length; i++) {
        const nextDistance = profileDistance + dist(ep[i - 1], ep[i]);
        if (
          Math.abs(nextDistance - target) < Math.abs(profileDistance - target)
        )
          index = i;
        profileDistance = nextDistance;
      }
      return {
        distance,
        elevation: ev[index] || 0,
        offset: ep[index] ? dist([w.lat, w.lng], ep[index]) : 0,
        index,
      };
    }
  }
  let bi = 0,
    bd = 1e99,
    c = 0,
    bc = 0;
  for (let i = 0; i < ep.length; i++) {
    let d = dist([w.lat, w.lng], ep[i]);
    if (d < bd) {
      bd = d;
      bi = i;
      bc = c;
    }
    if (i < ep.length - 1) c += dist(ep[i], ep[i + 1]);
  }
  const placement = routePlacements({ lat: w.lat, lng: w.lng })[0];
  return {
    distance: placement?.routeDistance ?? bc,
    elevation: ev[bi] || 0,
    offset: placement?.offset ?? bd,
    index: bi,
  };
}
function waypointsByProfileOrder() {
  return state.waypoints
    .flatMap((waypoint, order) =>
      waypointOccurrences(waypoint).map((occurrence) => ({
        ...occurrence,
        order,
      })),
    )
    .sort(
      (a, b) =>
        a.distance - b.distance || a.index - b.index || a.order - b.order,
    );
}
function savedRouteWaypointDistance(waypoint, route) {
  const segments = Array.isArray(route?.segments) ? route.segments : [];
  const routeSegments =
    segments.length > 0
      ? segments
      : [{ id: "saved-route", geometry: savedRouteGeometry(route) }];
  const position = waypoint.routePosition;
  if (position) {
    const segmentIndex = routeSegments.findIndex(
      (segment) => segment.id === position.segmentId,
    );
    if (segmentIndex >= 0) {
      return (
        routeSegments
          .slice(0, segmentIndex)
          .reduce(
            (distance, segment) =>
              distance + lineDist(segment.geometry || []),
            0,
          ) +
        clamp(position.fraction, 0, 1) *
          lineDist(routeSegments[segmentIndex].geometry || [])
      );
    }
  }
  const placement = routePlacements(
    { lat: +waypoint.lat, lng: +waypoint.lng },
    routeSegments,
  )[0];
  return placement?.routeDistance ?? 0;
}
function savedRouteWaypointOccurrences(waypoint, route) {
  let positions = [waypoint];
  if (waypoint.automatic && !waypoint.routePosition) {
    const limit =
      (cfg.automaticPoi.acceptanceYards[waypoint.type] || 150) * 0.9144;
    const segments =
      Array.isArray(route?.segments) && route.segments.length
        ? route.segments
        : [{ id: "saved-route", geometry: savedRouteGeometry(route) }];
    const visits = routePlacements(
      { lat: +waypoint.lat, lng: +waypoint.lng },
      segments,
    ).filter((candidate) => candidate.offset <= limit);
    if (visits.length) {
      positions = visits.map((visit) => ({
        ...waypoint,
        routePosition: {
          segmentId: visit.segmentId,
          fraction: visit.fraction,
        },
      }));
    }
  }
  return positions.map((position, occurrenceOrder) => ({
    waypoint: position,
    distance: savedRouteWaypointDistance(position, route),
    occurrenceOrder,
  }));
}
function waypointOccurrences(waypoint) {
  let positions = [waypoint];
  if (waypoint.automatic && !waypoint.routePosition) {
    const limit =
      (cfg.automaticPoi.acceptanceYards[waypoint.type] || 150) * 0.9144;
    const visits = routePlacements(waypoint).filter(
      (candidate) => candidate.offset <= limit,
    );
    if (visits.length) {
      positions = visits.map((visit) => ({
        ...waypoint,
        routePosition: {
          segmentId: visit.segmentId,
          fraction: visit.fraction,
        },
      }));
    }
  }
  return positions.map((position) => ({
    ...position,
    ...nearest(position),
  }));
}
function roadbook() {
  $("roadbook").innerHTML = waypointsByProfileOrder()
    .map(
      (w) =>
        `<div class=road data-poi-id="${esc(w.id)}" role="button" tabindex="0" aria-label="Show ${esc(w.name)} on map"><b>${(w.distance / 1609.344).toFixed(1)}</b><span>${esc(w.name)} · ${esc(w.type)}</span><span>${Math.round(w.elevation * 3.28084)} ft</span></div>`,
    )
    .join("");
}
function poiList() {
  $("poiList").innerHTML = "";
}
function editPoi(pid) {
  let w = state.waypoints.find((x) => x.id === pid),
    n = prompt("POI name", w.name);
  if (n === null) return;
  let t = prompt("POI type", w.type);
  if (t === null) return;
  w.name = n || w.name;
  w.type = t || w.type;
  w.automatic = false;
  render();
  autosave();
}
function deletePoi(pid) {
  let w = state.waypoints.find((x) => x.id === pid);
  if (!w || !confirm(`Delete ${w.name}?`)) return;
  state.waypoints = state.waypoints.filter((x) => x.id !== pid);
  hide();
  render();
  autosave();
}
function convertPoi(pid) {
  const w = state.waypoints.find((x) => x.id === pid);
  if (!w) return;
  w.automatic = false;
  delete w.osmId;
  hide();
  render();
  autosave();
  toast("POI converted to manual");
}
function hasKeyword(text, words) {
  return (words || []).some((word) =>
    new RegExp(
      `(^|[^a-z])${String(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`,
      "i",
    ).test(text),
  );
}
function isSignpost(x) {
  const values = [
    x.name,
    x.tags?.information,
    x.tags?.highway,
    x.tags?.man_made,
    x.osmClass,
    x.osmType,
    x.tags?.type,
  ];
  return values.some((value) =>
    /\b(?:guidepost|signpost)\b/i.test(String(value || "")),
  );
}
function classify(x) {
  if (isSignpost(x)) return "Custom";
  const text = [
      x.name,
      x.tags?.searchTerm,
      x.osmClass,
      x.osmType,
      x.displayName,
    ]
      .filter(Boolean)
      .join(" "),
    groups = cfg.automaticPoi.keywordGroups || {},
    campWords = [
      ...(groups.Camp || [
      "camp",
      "campground",
      "shelter",
      ]),
      "cabin",
      "cabins",
      "hut",
      "huts",
    ],
    summitWords = (groups.Summit || ["peak", "summit"]).filter(
      (word) => !["mountain", "mount"].includes(String(word).toLowerCase()),
    );
  if (hasKeyword(text, campWords)) return "Camp";
  if (hasKeyword(text, groups.Pass || ["pass", "saddle", "gap", "col"]))
    return "Pass";
  if (
    hasKeyword(text, groups.Lake || ["lake", "pond", "reservoir", "lagoon"]) ||
    x.tags?.natural === "water" ||
    x.tags?.water
  )
    return "Lake";
  if (
    hasKeyword(
      text,
      summitWords,
    ) ||
    x.tags?.natural === "peak"
  )
    return "Summit";
  if (hasKeyword(text, groups.Water || ["spring", "drinking water"]))
    return "Water";
  return "Custom";
}
function poiRouteSamples() {
  if (!geom.length) return [];
  const spacing = cfg.automaticPoi.corridorSampleMeters || 1200,
    out = [geom[0]];
  let acc = 0;
  for (let i = 1; i < geom.length; i++) {
    acc += dist(geom[i - 1], geom[i]);
    if (acc >= spacing) {
      out.push(geom[i]);
      acc = 0;
    }
  }
  const last = geom.at(-1);
  if (out.at(-1) !== last) out.push(last);
  return out;
}
async function discover() {
  if (!geom.length) return;
  const ys = geom.map((x) => x[0]),
    xs = geom.map((x) => x[1]),
    pad = cfg.automaticPoi.searchPaddingDegrees || 0.02;
  $("poiStatus").textContent = "Discovering named geographic features…";
  const r = await tf.pois({
      bbox: [
        Math.min(...ys) - pad,
        Math.min(...xs) - pad,
        Math.max(...ys) + pad,
        Math.max(...xs) + pad,
      ],
      samples: poiRouteSamples(),
    }),
    accepted = [],
    updated = [],
    removed = [],
    rejected = [];
  for (const x of r.items) {
    const type = classify(x);
    const name = x.name.toLowerCase(),
      manualMatch = state.waypoints.some(
        (w) =>
          !w.automatic &&
          (w.osmId === x.osmId || w.name.toLowerCase() === name),
      );
    if (manualMatch) continue;
    let existingIndex = state.waypoints.findIndex(
      (w) => w.automatic && w.osmId === x.osmId,
    );
    if (existingIndex < 0)
      existingIndex = state.waypoints.findIndex(
        (w) => w.automatic && w.name.toLowerCase() === name,
      );
    if (type === "Custom") {
      if (existingIndex >= 0) {
        removed.push(state.waypoints[existingIndex].name);
        state.waypoints.splice(existingIndex, 1);
      }
      continue;
    }
    const near = nearest({ lat: x.lat, lng: x.lng }),
      limit = (cfg.automaticPoi.acceptanceYards[type] || 150) * 0.9144;
    if (near.offset > limit) {
      rejected.push(
        `${x.name} (${type}) ${Math.round(near.offset / 0.9144)} yd`,
      );
      if (existingIndex >= 0) {
        removed.push(state.waypoints[existingIndex].name);
        state.waypoints.splice(existingIndex, 1);
      }
      continue;
    }
    if (existingIndex >= 0) {
      const existing = state.waypoints[existingIndex];
      if (
        existing.name !== x.name ||
        existing.type !== type ||
        existing.lat !== x.lat ||
        existing.lng !== x.lng ||
        existing.osmId !== x.osmId
      ) {
        Object.assign(existing, {
          lat: x.lat,
          lng: x.lng,
          name: x.name,
          type,
          osmId: x.osmId,
        });
        updated.push(x.name);
      }
      continue;
    }
    state.waypoints.push({
      id: uid(),
      lat: x.lat,
      lng: x.lng,
      name: x.name,
      type,
      automatic: true,
      osmId: x.osmId,
    });
    accepted.push(x.name);
  }
  lastPoiDiagnostics = {
    provider: r.provider,
    diagnostics: r.diagnostics,
    candidates: r.items.length,
    accepted: accepted.length,
    updated: updated.length,
    removed: removed.length,
    rejected: rejected.length,
    rawNames: r.rawNames,
    rejectedNames: rejected,
    searchTerms: cfg.automaticPoi.searchTerms,
    acceptanceYards: cfg.automaticPoi.acceptanceYards,
    overpassMirrors: cfg.automaticPoi.overpassMirrors,
    corridorRadiusMeters: cfg.automaticPoi.corridorRadiusMeters,
    corridorSampleMeters: cfg.automaticPoi.corridorSampleMeters,
  };
  $("poiStatus").textContent =
    `${accepted.length} added, ${updated.length} updated, ${removed.length} removed from ${r.items.length} named candidates · Diagnostics available`;
  if (accepted.length || updated.length || removed.length) {
    render();
    autosave();
  }
}
function meta() {
  state.name = $("name").value || "Untitled";
  state.region = $("region").value;
  state.category = $("category").value;
  state.description = $("description").value;
  state.tags = $("tags")
    .value.split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}
function showMeta() {
  $("name").value = state.name;
  $("region").value = state.region;
  $("category").value = state.category;
  $("description").value = state.description;
  $("tags").value = state.tags.join(", ");
  $("favorite").textContent = state.favorite ? "★ Favorite" : "☆ Favorite";
  $("completed").textContent = state.completed ? "Completed" : "Mark completed";
}
function autosave() {
  if (!state || (deletingRouteId !== null && id === deletingRouteId)) return;
  clearTimeout(timer);
  timer = setTimeout(save, 700);
}
async function save() {
  if (!state || (deletingRouteId !== null && id === deletingRouteId)) return;
  const savedState = state;
  const savedId = id;
  meta();
  let r = await tf.save({
    id: savedId,
    ...savedState,
    route: savedState,
    distance_m: savedState.distance_m || 0,
    gain_m: savedState.gain_m || 0,
  });
  if (
    state !== savedState ||
    id !== savedId ||
    (deletingRouteId !== null && deletingRouteId === savedId)
  )
    return;
  id = r.id;
  $("saved").textContent = "Saved automatically";
  library();
}
async function library() {
  let [a, trips] = await Promise.all([
    tf.list({ search: $("libSearch").value, filter }),
    tf.tripList(),
  ]);
  $("routes").innerHTML = a
    .map(
      (r) =>
        `<div class="route ${r.id === id ? "selected" : ""}" data-id="${esc(r.id)}"><b>${esc(r.name)}</b><small>${(r.distance_m / 1609.344).toFixed(1)} mi</small></div>`,
    )
    .join("");
  document
    .querySelectorAll("#routes .route")
    .forEach((x) => (x.onclick = () => openRoute(x.dataset.id)));
  $("tripList").innerHTML = trips
    .map(
      (trip) =>
        `<div class="tripCard" data-trip-id="${esc(trip.id)}"><b>${esc(trip.name)}</b><small>${trip.route_count} ${trip.route_count === 1 ? "project" : "projects"} · ${(trip.distance_m / 1609.344).toFixed(1)} mi</small></div>`,
    )
    .join("");
  document.querySelectorAll(".tripCard").forEach((item) => {
    item.onclick = () => openTrip(item.dataset.tripId);
  });
}
async function openRoute(x) {
  await flushCurrentRoute();
  let r = await tf.get(x);
  if (!r) {
    toast("Saved project not found");
    return;
  }
  closeTripView();
  id = x;
  state = r.route;
  state.waypoints = state.waypoints || [];
  Object.assign(state, {
    name: r.name,
    description: r.description,
    region: r.region,
    category: r.category || "Day Hike",
    tags: r.tags,
    favorite: !!r.favorite,
    completed: !!r.completed,
  });
  $("empty").style.display = "none";
  $("routeEditor").style.display = "block";
  clearElevationProfile();
  showMeta();
  await render();
  if (geom.length) map.fitBounds(L.latLngBounds(geom), { padding: [35, 35] });
}
async function openTrip(tripId) {
  await flushCurrentRoute();
  const loadToken = ++tripLoadToken;
  try {
    const trip = await tf.tripGet(tripId);
    if (loadToken !== tripLoadToken) return;
    if (!trip) {
      toast("Group not found");
      await library();
      return;
    }
    tripView = trip;
    tripDraft = {
      name: trip.name,
      routeIds: trip.stages.map((stage) => stage.id),
      addedRoutes: {},
    };
    state = { waypoints: [] };
    id = null;
    clearElevationProfile();
    $("empty").style.display = "none";
    $("routeEditor").style.display = "none";
    tripPanel.style.display = "block";
    $("profilePane").querySelector("b").textContent = "Group elevation profile";
    drawTripMap();
    await renderTripPanel();
    const distance = trip.stages.reduce(
      (total, stage) =>
        total +
        (+stage.distance_m || lineDist(savedRouteGeometry(stage.route))),
      0,
    );
    const storedAscent = trip.stages.reduce(
      (total, stage) => total + (+stage.gain_m || 0),
      0,
    );
    updateTripStats(distance, storedAscent, null);
    await loadTripElevation(trip, loadToken);
  } catch (e) {
    if (loadToken === tripLoadToken) {
      if ($("tripLoss")) $("tripLoss").textContent = "Unavailable";
      profile();
      toast(`Could not load group elevation: ${e.message}`);
    }
  }
}
function savedRouteGeometry(route) {
  const geometry = [];
  const pointsById = new Map(
    (route?.points || []).map((point) => [point.id, point]),
  );
  (route?.segments || []).forEach((segment) => {
    let points = Array.isArray(segment.geometry) ? segment.geometry : [];
    if (segment.resolvedMode === "trail") {
      const start = pointsById.get(segment.fromId),
        end = pointsById.get(segment.toId);
      if (start && end) {
        points =
          routeGeometryWithEndpoints(
            points,
            [+start.lat, +start.lng],
            [+end.lat, +end.lng],
          ) || points;
      }
    }
    appendGeometry(
      geometry,
      points.filter(
        (point) =>
          Array.isArray(point) &&
          Number.isFinite(+point[0]) &&
          Number.isFinite(+point[1]),
      ),
    );
  });
  if (geometry.length < 2 && route?.points?.length > 1)
    return route.points.map((point) => [+point.lat, +point.lng]);
  return geometry;
}
function drawTripMap() {
  clearMap();
  const allPoints = [];
  const colors = ["#e65c2f", "#256c4a", "#2878b5", "#8a4fa3", "#d28a00"];
  tripView.stages.forEach((stage, index) => {
    const points = savedRouteGeometry(stage.route);
    allPoints.push(...points);
    if (points.length > 1) {
      const line = L.polyline(points, {
        color: colors[index % colors.length],
        weight: 5,
      }).addTo(map);
      line.bindTooltip(`Day ${index + 1}: ${esc(stage.name)}`);
      lines.push(line);
    }
    (stage.route?.waypoints || []).forEach((poi) => {
      if (!Number.isFinite(+poi.lat) || !Number.isFinite(+poi.lng)) return;
      const name = poi.name || poi.type || "POI";
      const marker = L.marker([+poi.lat, +poi.lng], {
        icon: L.divIcon({ className: "poiLabel", html: esc(name) }),
      }).addTo(map);
      marker.bindTooltip(`Day ${index + 1}: ${esc(name)} · ${esc(poi.type || "POI")}`);
      marks.push(marker);
      allPoints.push([+poi.lat, +poi.lng]);
    });
  });
  if (allPoints.length > 1)
    map.fitBounds(L.latLngBounds(allPoints), { padding: [35, 35] });
}
async function renderTripPanel() {
  if (!tripView || !tripDraft) return;
  const tripId = tripView.id;
  const routes = await tf.list({ search: "", filter: "all" });
  if (!tripView || !tripDraft || tripView.id !== tripId) return;
  const stageIds = new Set(tripDraft.routeIds);
  const stagesById = new Map(
    tripView.stages.map((stage) => [stage.id, stage]),
  );
  const tripStages = tripDraft.routeIds.map((routeId) => {
    return stagesById.get(routeId) || tripDraft.addedRoutes[routeId] || null;
  }).filter(Boolean);
  const tripPois = tripStages.flatMap((stage, stageIndex) =>
    (stage.route?.waypoints || []).flatMap((poi, poiIndex) =>
      savedRouteWaypointOccurrences(poi, stage.route).map(
        ({ waypoint, distance, occurrenceOrder }) => ({
          stageIndex,
          poiIndex,
          poi: waypoint,
          distance,
          occurrenceOrder,
        }),
      ),
    ),
  ).sort(
    (a, b) =>
      a.stageIndex - b.stageIndex ||
      a.distance - b.distance ||
      a.poiIndex - b.poiIndex ||
      a.occurrenceOrder - b.occurrenceOrder,
  );
  tripPanel.innerHTML = `
    <div id="tripEditControls">
      <h2>Group</h2>
      <div class="row"><input id="tripNameInput" value="${esc(tripDraft.name)}" aria-label="Group name"><button id="tripSaveName">Save</button></div>
      <div class="row"><select id="tripAddSelect" aria-label="Select saved project to add"><option value="">Select a saved project to add…</option>${routes
        .filter((route) => !stageIds.has(route.id))
        .map(
          (route) =>
            `<option value="${esc(route.id)}">${esc(route.name)}</option>`,
        )
        .join("")}</select></div>
      <p class="hint">Add existing saved projects as days. Changes are not saved until you select Save.</p>
    </div>
    <div class="stats tripStats">
      <div>Distance<strong id="tripDistance">--</strong></div>
      <div>Ascent<strong id="tripGain">--</strong></div>
      <div>Descent<strong id="tripLoss">--</strong></div>
    </div>
    <h3>Days</h3>
    <div id="tripStages">${tripStages
      .map(
        (stage, index) => `
          <div class="tripStage">
            <div class="tripStageInfo"><b>Day ${index + 1}: ${esc(stage.name)}</b><small>${((+stage.distance_m || lineDist(savedRouteGeometry(stage.route))) / 1609.344).toFixed(2)} mi</small></div>
            <div class="row">
              <button data-trip-open="${esc(stage.id)}" title="Edit project">Edit</button>
              <button data-trip-up="${index}" ${index === 0 ? "disabled" : ""} aria-label="Move day up">↑</button>
              <button data-trip-down="${index}" ${index === tripStages.length - 1 ? "disabled" : ""} aria-label="Move day down">↓</button>
              <button data-trip-remove="${esc(stage.id)}">Remove</button>
            </div>
          </div>`,
      )
      .join("")}</div>
    <h3>Points of Interest (${tripPois.length})</h3>
    <div id="tripPoiList">${tripPois.length ? tripPois
      .map(
        ({ stageIndex, poiIndex, poi }) => `
          <div class="tripPoi">
            <button data-trip-poi-stage="${stageIndex}" data-trip-poi-index="${poiIndex}">${esc(poi.name || poi.type || "POI")}</button>
            <small>Day ${stageIndex + 1} · ${esc(poi.type || "POI")}</small>
          </div>`,
      )
      .join("") : '<p class="hint">No saved POIs in this group yet.</p>'}</div>
    <h3>Remove days from group</h3>
    <select id="tripRemoveSelect" multiple size="${Math.min(Math.max(tripStages.length, 2), 5)}" aria-label="Select days to remove">${tripStages
      .map(
        (stage, index) =>
          `<option value="${esc(stage.id)}">Day ${index + 1}: ${esc(stage.name)}</option>`,
      )
      .join("")}</select>
    <div class="row"><button id="tripRemoveButton" ${tripStages.length ? "" : "disabled"}>Remove selected days</button></div>
    <p class="hint">Ctrl-click or Shift-click to select multiple days. Saved projects remain in your library.</p>
    <div class="row"><button id="tripDeleteButton">Delete group</button><button id="tripBackButton">Route library</button></div>`;
  $("tripSaveName").disabled = tripSaveInProgress;
  $("tripAddSelect").disabled = tripSaveInProgress;
  $("tripRemoveSelect").disabled = tripSaveInProgress || !tripStages.length;
  $("tripRemoveButton").disabled = tripSaveInProgress || !tripStages.length;
  $("tripNameInput").oninput = (event) => {
    tripDraft.name = event.target.value;
  };
  $("tripSaveName").onclick = () => persistTripChanges();
  $("tripNameInput").onkeydown = (event) => {
    if (event.key === "Enter") persistTripChanges();
  };
  $("tripAddSelect").onchange = async () => {
    const routeId = $("tripAddSelect").value;
    if (!routeId || tripDraft.routeIds.includes(routeId)) return;
    const draft = tripDraft;
    const groupId = tripView.id;
    try {
      const savedRoute = await tf.get(routeId);
      if (tripDraft !== draft || tripView?.id !== groupId) return;
      if (!savedRoute) {
        toast("Saved project not found");
        return;
      }
      draft.routeIds.push(routeId);
      draft.addedRoutes[routeId] = { ...savedRoute, id: routeId };
      await persistTripChanges();
    } catch (e) {
      toast(`Could not add project: ${e.message}`);
    }
  };
  document.querySelectorAll("[data-trip-open]").forEach((button) => {
    button.onclick = () => {
      if (tripHasUnsavedChanges()) {
        toast("Save group changes before editing a project");
        return;
      }
      openRoute(button.dataset.tripOpen);
    };
  });
  document.querySelectorAll("[data-trip-poi-stage]").forEach((button) => {
    button.onclick = () => {
      const stage = tripStages[Number(button.dataset.tripPoiStage)];
      const poi = stage?.route?.waypoints?.[Number(button.dataset.tripPoiIndex)];
      if (poi) focusPoi(poi);
    };
  });
  document.querySelectorAll("[data-trip-up], [data-trip-down]").forEach(
    (button) => {
      button.onclick = () => {
        const index = Number(button.dataset.tripUp ?? button.dataset.tripDown);
        const nextIndex = button.hasAttribute("data-trip-up")
          ? index - 1
          : index + 1;
        [tripDraft.routeIds[index], tripDraft.routeIds[nextIndex]] = [
          tripDraft.routeIds[nextIndex],
          tripDraft.routeIds[index],
        ];
        renderTripPanel();
      };
    },
  );
  document.querySelectorAll("[data-trip-remove]").forEach((button) => {
    button.onclick = () => removeTripRoutes([button.dataset.tripRemove]);
  });
  $("tripRemoveButton").onclick = () => {
    const routeIds = Array.from($("tripRemoveSelect").selectedOptions).map(
      (option) => option.value,
    );
    removeTripRoutes(routeIds);
  };
  $("tripDeleteButton").onclick = deleteTrip;
  $("tripBackButton").onclick = () => {
    if (
      tripHasUnsavedChanges() &&
      !confirm("Discard unsaved group changes?")
    )
      return;
    empty();
    library();
  };
}
function tripHasUnsavedChanges() {
  return (
    tripDraft.name !== tripView.name ||
    tripDraft.routeIds.length !== tripView.stages.length ||
    tripDraft.routeIds.some(
      (routeId, index) => routeId !== tripView.stages[index]?.id,
    )
  );
}
async function persistTripChanges() {
  if (!tripView || !tripDraft || tripSaveInProgress) return;
  const tripId = tripView.id;
  const draft = tripDraft;
  const name = draft.name.trim();
  if (!name) {
    toast("Enter a group name");
    return;
  }
  tripSaveInProgress = true;
  $("tripSaveName").disabled = true;
  $("tripAddSelect").disabled = true;
  if ($("tripRemoveSelect")) $("tripRemoveSelect").disabled = true;
  if ($("tripRemoveButton")) $("tripRemoveButton").disabled = true;
  try {
    await tf.tripSave({ id: tripId, name, routeIds: draft.routeIds });
    if (tripView?.id !== tripId) return;
    await library();
    await openTrip(tripId);
  } catch (e) {
    toast(`Could not save group: ${e.message}`);
  } finally {
    tripSaveInProgress = false;
    if (tripView?.id === tripId) {
      if ($("tripSaveName")) $("tripSaveName").disabled = false;
      if ($("tripAddSelect")) $("tripAddSelect").disabled = false;
      if ($("tripRemoveSelect"))
        $("tripRemoveSelect").disabled = !tripDraft.routeIds.length;
      if ($("tripRemoveButton"))
        $("tripRemoveButton").disabled = !tripDraft.routeIds.length;
    }
  }
}
async function removeTripRoutes(routeIds) {
  if (!tripView || !tripDraft || !routeIds.length) return;
  const selectedIds = new Set(routeIds);
  const count = tripDraft.routeIds.filter((routeId) =>
    selectedIds.has(routeId),
  ).length;
  if (!count || !confirm(`Remove ${count} day${count === 1 ? "" : "s"} from this group? Saved projects will remain in your library.`))
    return;
  tripDraft.routeIds = tripDraft.routeIds.filter(
    (routeId) => !selectedIds.has(routeId),
  );
  await persistTripChanges();
}
async function deleteTrip() {
  if (!tripView || !confirm(`Delete group "${tripView.name}"? Saved projects will remain.`))
    return;
  const tripId = tripView.id;
  try {
    await tf.tripDelete(tripId);
    empty();
    await library();
    toast("Group deleted; saved projects were kept");
  } catch (e) {
    toast(`Could not delete group: ${e.message}`);
  }
}
function updateTripStats(distance, gain, loss) {
  $("tripDistance").textContent = `${(distance / 1609.344).toFixed(2)} mi`;
  $("tripGain").textContent =
    gain === null ? "Calculating…" : `${Math.round(gain * 3.28084)} ft`;
  $("tripLoss").textContent =
    loss === null ? "Calculating…" : `${Math.round(loss * 3.28084)} ft`;
}
async function loadTripElevation(trip, loadToken) {
  const allPoints = [];
  const allElevations = [];
  const allDistances = [];
  const allPois = [];
  const boundaries = [];
  let ascent = 0;
  let descent = 0;
  let tripDistance = 0;
  for (let day = 0; day < trip.stages.length; day++) {
    const routePoints = savedRouteGeometry(trip.stages[day].route);
    if (routePoints.length < 2) continue;
    const densePoints = dense(routePoints, cfg.elevation.sampleSpacingMeters);
    const maxSamples = cfg.elevation.maximumSamples;
    const samples =
      densePoints.length <= maxSamples
        ? densePoints
        : Array.from(
            { length: maxSamples },
            (_, index) =>
              densePoints[
                Math.round((index * (densePoints.length - 1)) / (maxSamples - 1))
              ],
          );
    const response = await tf.elevation(samples);
    if (loadToken !== tripLoadToken || tripView?.id !== trip.id) return;
    if (
      !Array.isArray(response.results) ||
      response.results.length !== samples.length ||
      response.results.some((result) => !Number.isFinite(+result.elevation))
    )
      throw new Error(`Incomplete elevation data for day ${day + 1}`);
    const elevations = response.results.map((result) => +result.elevation);
    const profileOffset = allElevations.length;
    (trip.stages[day].route?.waypoints || []).forEach((poi) => {
      if (!Number.isFinite(+poi.lat) || !Number.isFinite(+poi.lng)) return;
      let nearestIndex = 0;
      let nearestDistance = Infinity;
      samples.forEach((point, index) => {
        const distance = dist([+poi.lat, +poi.lng], point);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = index;
        }
      });
      allPois.push({
        ...poi,
        lat: +poi.lat,
        lng: +poi.lng,
        index: profileOffset + nearestIndex,
        elevation: elevations[nearestIndex],
        tripDay: day + 1,
      });
    });
    if (allElevations.length)
      boundaries.push({ index: allElevations.length, label: `Day ${day + 1}` });
    for (let index = 1; index < elevations.length; index++) {
      const change = elevations[index] - elevations[index - 1];
      if (change > 2) ascent += change;
      if (change < -2) descent -= change;
    }
    const sampleDistances = [0];
    for (let index = 1; index < samples.length; index++)
      sampleDistances.push(
        sampleDistances[index - 1] + dist(samples[index - 1], samples[index]),
      );
    const routeDistance =
      +trip.stages[day].distance_m || lineDist(routePoints) || 0;
    const sampledDistance = sampleDistances.at(-1) || 0;
    const distanceScale =
      sampledDistance > 0 ? routeDistance / sampledDistance : 1;
    allDistances.push(
      ...sampleDistances.map(
        (sampleDistance) => tripDistance + sampleDistance * distanceScale,
      ),
    );
    tripDistance += routeDistance;
    allPoints.push(...samples);
    allElevations.push(...elevations);
  }
  if (loadToken !== tripLoadToken || tripView?.id !== trip.id) return;
  ep = allPoints;
  ev = allElevations;
  tripProfileDistances = allDistances;
  tripProfileBreaks = boundaries;
  tripProfilePois = allPois;
  resetProfileWindow();
  profile();
  const distance = trip.stages.reduce(
    (total, stage) =>
      total +
      (+stage.distance_m || lineDist(savedRouteGeometry(stage.route)) || 0),
    0,
  );
  updateTripStats(distance, ascent, descent);
  if (trip.stages.length && allElevations.length < 2)
    toast("No route geometry to chart for this group");
}
async function delRoute() {
  if (!id || !state || !confirm(`Delete ${state.name}?`)) return;

  const routeId = id;
  deletingRouteId = routeId;
  clearTimeout(timer);
  timer = null;

  try {
    await tf.remove(routeId);
    if (id === routeId) empty();
    await library();
    toast("Route deleted");
  } catch (e) {
    toast(`Could not delete route: ${e.message}`);
  } finally {
    if (deletingRouteId === routeId) deletingRouteId = null;
  }
}
async function dup() {
  if (id) openRoute(await tf.duplicate(id));
}
function undo() {
  if (h.length) {
    f.push(JSON.stringify(state));
    state = JSON.parse(h.pop());
    render();
    autosave();
  }
}
function redo() {
  if (f.length) {
    h.push(JSON.stringify(state));
    state = JSON.parse(f.pop());
    render();
    autosave();
  }
}
async function search() {
  let q = $("placeSearch").value.trim();
  if (!q) return;
  let a = await tf.search(q);
  $("results").innerHTML = a
    .map(
      (x) =>
        `<div class=result data-y="${x.lat}" data-x="${x.lon}">${esc(x.display_name)}</div>`,
    )
    .join("");
  document
    .querySelectorAll(".result")
    .forEach(
      (x) => (x.onclick = () => map.setView([+x.dataset.y, +x.dataset.x], 14)),
    );
}
function hide() {
  $("menu").style.display = "none";
  $("poiMenu").style.display = "none";
}
async function report() {
  const group = tripView;
  if (!group && (!state || !geom.length)) return;
  if (group) {
    const points = group.stages.flatMap((stage) => [
      ...savedRouteGeometry(stage.route),
      ...(stage.route?.waypoints || [])
        .filter((poi) => Number.isFinite(+poi.lat) && Number.isFinite(+poi.lng))
        .map((poi) => [+poi.lat, +poi.lng]),
    ]);
    if (!points.length) {
      toast("No route or POI geometry to print for this group");
      return;
    }
    if (points.length > 1)
      map.fitBounds(L.latLngBounds(points), { padding: [55, 55] });
    else map.setView(points[0], 15);
  } else {
    map.fitBounds(L.latLngBounds(geom), { padding: [55, 55] });
  }
  await new Promise((r) => setTimeout(r, 1500));
  const previousWindow = {
    start: profileWindowStart,
    size: profileWindowSize,
  };
  resetProfileWindow();
  profile();
  const profileData = $("profile").toDataURL();
  profileWindowStart = previousWindow.start;
  profileWindowSize = previousWindow.size;
  profile();
  let rect = $("map").getBoundingClientRect(),
    rows = group
      ? tripReportRoadbook(group)
      : waypointsByProfileOrder()
          .map(
            (w) =>
              `<div class=road><span>${(w.distance / 1609.344).toFixed(1)} mi</span><b>${esc(w.name)}</b><span>${esc(w.type)}</span><span>${Math.round(w.elevation * 3.28084)} ft</span></div>`,
          )
          .join(""),
    r = await tf.report({
      mapRect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      profileData,
      title: esc(group ? group.name : state.name),
      description: group
        ? esc(group.stages.map((stage, index) => `Day ${index + 1}: ${stage.name}`).join(" · "))
        : esc(state.description),
      stats: group
        ? `<div><b>Days</b><br>${group.stages.length}</div><div><b>Distance</b><br>${$("tripDistance").textContent}</div><div><b>Ascent / Descent</b><br>${$("tripGain").textContent} / ${$("tripLoss").textContent}</div>`
        : `<div><b>Distance</b><br>${(state.distance_m / 1609.344).toFixed(2)} mi</div><div><b>Gain</b><br>${$("gain").textContent}</div><div><b>Loss</b><br>${$("loss").textContent}</div>`,
      roadbook: rows,
    });
  if (!r.ok) toast("Print preview failed: " + r.message);
}
function tripReportRoadbook(trip) {
  let distanceOffset = 0;
  const rows = [];
  trip.stages.forEach((stage, stageIndex) => {
    rows.push(
      `<div class="roadbookDay"><b>Day ${stageIndex + 1}: ${esc(stage.name)}</b></div>`,
    );
    const orderedPois = (stage.route?.waypoints || [])
      .flatMap((poi, poiIndex) =>
        savedRouteWaypointOccurrences(poi, stage.route).map(
          ({ waypoint, distance, occurrenceOrder }) => ({
            poi: waypoint,
            poiIndex,
            distance,
            occurrenceOrder,
          }),
        ),
      )
      .sort(
        (a, b) =>
          a.distance - b.distance ||
          a.poiIndex - b.poiIndex ||
          a.occurrenceOrder - b.occurrenceOrder,
      );
    orderedPois.forEach(({ poi, distance }) => {
      const profilePoi = poi.id
        ? tripProfilePois.find(
            (item) => item.tripDay === stageIndex + 1 && item.id === poi.id,
          )
        : null;
      const elevation = Number.isFinite(profilePoi?.elevation)
        ? `${Math.round(profilePoi.elevation * 3.28084)} ft`
        : "--";
      rows.push(
        `<div class=road><span>${((distanceOffset + distance) / 1609.344).toFixed(1)} mi</span><b>${esc(poi.name || "POI")}</b><span>Day ${stageIndex + 1} · ${esc(poi.type || "POI")}</span><span>${elevation}</span></div>`,
      );
    });
    distanceOffset +=
      +stage.distance_m || lineDist(savedRouteGeometry(stage.route)) || 0;
  });
  return rows.join("");
}
function exportGeom() {
  let o = [];
  state.segments.forEach((s) => {
    let points = segmentGeometry(s);
    if (s.resolvedMode === "manual") points = dense(points, 25);
    appendGeometry(o, points);
  });
  return o;
}
function xml(s) {
  return esc(s).replace(/&#39;/g, "&apos;");
}
function gpx() {
  let g = exportGeom(),
    wps = state.waypoints
      .map(
        (w) =>
          `<wpt lat="${w.lat}" lon="${w.lng}"><name>${xml(w.name)}</name><type>${xml(w.type)}</type></wpt>`,
      )
      .join(""),
    trk = g
      .map(
        (p, i) =>
          `<trkpt lat="${p[0]}" lon="${p[1]}"><ele>${ev[Math.round((i * (ev.length - 1)) / Math.max(1, g.length - 1))] || 0}</ele></trkpt>`,
      )
      .join("");
  return `<?xml version="1.0"?><gpx version="1.1" creator="TrailForge 2.1.0" xmlns="http://www.topografix.com/GPX/1/1">${wps}<trk><name>${xml(state.name)}</name><trkseg>${trk}</trkseg></trk></gpx>`;
}
const KML_TRAIL_STYLE =
  '<Style id="trailLine"><LineStyle><color>ff2f5ce6</color><width>6</width></LineStyle></Style>';
function kml() {
  let g = exportGeom(),
    wps = state.waypoints
      .map(
        (w) =>
          `<Placemark><name>${xml(w.name)}</name><description>${xml(w.type)}</description><Point><coordinates>${w.lng},${w.lat},0</coordinates></Point></Placemark>`,
      )
      .join(""),
    coords = g
      .map(
        (p, i) =>
          `${p[1]},${p[0]},${ev[Math.round((i * (ev.length - 1)) / Math.max(1, g.length - 1))] || 0}`,
      )
      .join(" ");
  return `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${KML_TRAIL_STYLE}${wps}<Placemark><styleUrl>#trailLine</styleUrl><LineString><tessellate>1</tessellate><coordinates>${coords}</coordinates></LineString></Placemark></Document></kml>`;
}
function tripGpx() {
  if (!tripView) return null;
  const tracks = tripView.stages
    .map((stage, stageIndex) => {
      const route = stage.route || {};
      const geometry = savedRouteGeometry(route);
      const trackPoints = geometry
        .map(
          (point) =>
            `<trkpt lat="${point[0]}" lon="${point[1]}"><ele>0</ele></trkpt>`,
        )
        .join("");
      const waypoints = (route.waypoints || [])
        .map(
          (poi) =>
            `<wpt lat="${poi.lat}" lon="${poi.lng}"><name>${xml(poi.name || poi.type || "POI")}</name><type>${xml(poi.type || "POI")}</type></wpt>`,
        )
        .join("");
      return `${waypoints}<trk><name>${xml(`Day ${stageIndex + 1}: ${stage.name}`)}</name><trkseg>${trackPoints}</trkseg></trk>`;
    })
    .join("");
  return `<?xml version="1.0"?><gpx version="1.1" creator="TrailForge 2.1.0" xmlns="http://www.topografix.com/GPX/1/1">${tracks}</gpx>`;
}
function tripKml() {
  if (!tripView) return null;
  const folders = tripView.stages
    .map((stage, stageIndex) => {
      const route = stage.route || {};
      const coordinates = savedRouteGeometry(route)
        .map((point) => `${point[1]},${point[0]},0`)
        .join(" ");
      const waypoints = (route.waypoints || [])
        .filter(
          (poi) =>
            Number.isFinite(+poi.lat) && Number.isFinite(+poi.lng),
        )
        .map(
          (poi) =>
            `<Placemark><name>${xml(poi.name || poi.type || "POI")}</name><description>${xml(poi.type || "POI")}</description><Point><coordinates>${poi.lng},${poi.lat},0</coordinates></Point></Placemark>`,
        )
        .join("");
      return `<Folder><name>${xml(`Day ${stageIndex + 1}: ${stage.name}`)}</name>${waypoints}<Placemark><name>${xml(`Day ${stageIndex + 1} route`)}</name><styleUrl>#trailLine</styleUrl><LineString><tessellate>1</tessellate><coordinates>${coordinates}</coordinates></LineString></Placemark></Folder>`;
    })
    .join("");
  return `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(tripView.name)}</name>${KML_TRAIL_STYLE}${folders}</Document></kml>`;
}
async function openInEarth() {
  const content = tripView ? tripKml() : state ? kml() : null;
  if (!content) {
    toast(tripView ? "No group routes to open" : "Open a trip before using Google Earth");
    return;
  }
  try {
    const result = await tf.earth(content);
    if (typeof result === "string" && result) {
      toast(`Google Earth could not open the file: ${result}`);
    } else {
      toast(tripView ? "Opening group in Google Earth" : "Opening trip in Google Earth");
    }
  } catch (error) {
    toast(`Could not open Google Earth: ${error.message}`);
  }
}
async function openInEarthWeb() {
  const content = tripView ? tripKml() : state ? kml() : null;
  if (!content) {
    toast(tripView ? "No group routes to open" : "Open a trip before using Google Earth");
    return;
  }
  const name = tripView ? tripView.name : state.name;
  try {
    const savedPath = await tf.export({
      content,
      defaultName: `${name.replace(/[^a-z0-9]+/gi, "-")}.kml`,
      type: "kml",
    });
    if (!savedPath) return;
    await tf.earthWeb();
    toast("KML saved. In Earth Web, choose New > Import file > Upload from device.");
  } catch (error) {
    toast(`Could not open Google Earth Web: ${error.message}`);
  }
}
async function exportFile(t) {
  const content = tripView
    ? t === "gpx"
      ? tripGpx()
      : tripKml()
    : state && geom.length
      ? t === "gpx"
        ? gpx()
        : kml()
      : null;
  if (!content) {
    toast(tripView ? "No group routes to export" : "Open a trip before exporting");
    return;
  }
  const name = tripView ? tripView.name : state.name;
  await tf.export({
    content,
    defaultName: `${name.replace(/[^a-z0-9]+/gi, "-")}.${t}`,
    type: t,
  });
}
init().catch((e) => toast(e.message));
