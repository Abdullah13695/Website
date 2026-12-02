// RouteWise AI frontend. Set API_BASE to your C++ server to enable server persistence.
const API_BASE = ""; // e.g. "http://localhost:8080"
const $ = id => document.getElementById(id);
let map, markers = [], routeLayer = null, latestTrip = null, authMode = "login";
let locations = [];

function toast(message){const t=$("toast");t.textContent=message;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2600)}
function addStop(value=""){const row=document.createElement("div");row.className="stop-row";const input=document.createElement("input");input.className="stop-input";input.placeholder=`Destination ${$("stops").children.length+1}`;input.value=value;const remove=document.createElement("button");remove.className="remove-stop";remove.textContent="×";remove.title="Remove destination";remove.onclick=()=>{row.remove();refreshStopLabels()};row.append(input,remove);$("stops").append(row);refreshStopLabels()}
function refreshStopLabels(){$("stopCount").textContent=`${$("stops").children.length} stops`;[...document.querySelectorAll(".stop-input")].forEach((e,i)=>e.placeholder=`Destination ${i+1}`)}
$("addStop").onclick=()=>addStop();
addStop();addStop();

function initMap(){map=L.map("map").setView([33.6844,73.0479],11);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map)}
initMap();

async function geocode(query){
  const response=await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`);
  if(!response.ok)throw new Error("Location search service is unavailable.");
  const data=await response.json();if(!data.length)throw new Error(`Could not find: ${query}`);
  return {name:query,lat:+data[0].lat,lon:+data[0].lon};
}
async function roadRoute(points){
  const coords=points.map(p=>`${p.lon},${p.lat}`).join(";");
  const response=await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`);
  if(!response.ok)throw new Error("Routing service is unavailable.");
  const data=await response.json();if(data.code!=="Ok"||!data.routes?.length)throw new Error("No road route found for these locations.");
  return {distance:data.routes[0].distance/1000,duration:data.routes[0].duration/60,geometry:data.routes[0].geometry};
}
async function distanceMatrix(points){
  // OSRM table service returns road-network distance estimates for each point pair.
  const coords=points.map(p=>`${p.lon},${p.lat}`).join(";");
  const r=await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?annotations=distance,duration`);
  if(!r.ok)throw new Error("Could not calculate route matrix.");
  const d=await r.json();if(d.code!=="Ok")throw new Error("Route matrix could not be calculated.");
  return d.distances.map(row=>row.map(v=>v==null?Infinity:v/1000));
}
function nearestNeighbor(matrix){
  const n=matrix.length, order=[0], remaining=new Set(Array.from({length:n-1},(_,i)=>i+1));
  while(remaining.size){const last=order[order.length-1];let best=null,cost=Infinity;for(const j of remaining){if(matrix[last][j]<cost){cost=matrix[last][j];best=j}}if(best===null||!Number.isFinite(cost))throw new Error("Some stops cannot be connected by the routing service.");order.push(best);remaining.delete(best)}
  return order;
}
function routeCost(order,m){let sum=0;for(let i=0;i<order.length-1;i++)sum+=m[order[i]][order[i+1]];return sum}
function twoOpt(order,m){
  let best=order.slice(),improved=true,loops=0;
  while(improved&&loops++<30){improved=false;for(let i=1;i<best.length-2;i++)for(let k=i+1;k<best.length-1;k++){const candidate=best.slice();candidate.splice(i,k-i+1,...best.slice(i,k+1).reverse());if(routeCost(candidate,m)+1e-7<routeCost(best,m)){best=candidate;improved=true}}}
  return best;
}
function clearMap(){markers.forEach(m=>map.removeLayer(m));markers=[];if(routeLayer){map.removeLayer(routeLayer);routeLayer=null}}
function drawMap(points,geometry){clearMap();points.forEach((p,i)=>{const marker=L.marker([p.lat,p.lon]).addTo(map).bindPopup(`${i===0?"Start":`Stop ${i}`}: ${p.name}`);markers.push(marker)});routeLayer=L.geoJSON(geometry,{style:{color:"#168b82",weight:5,opacity:.85}}).addTo(map);map.fitBounds(routeLayer.getBounds().pad(.15))}
function fmtDuration(minutes){const h=Math.floor(minutes/60),m=Math.round(minutes%60);return h?`${h}h ${m}m`:`${m} min`}
async function planJourney(){
  const start=$("start").value.trim(), stops=[...document.querySelectorAll(".stop-input")].map(x=>x.value.trim()).filter(Boolean);
  if(!start||stops.length<1){toast("Enter a starting location and at least one destination.");return}
  const btn=$("planBtn");btn.disabled=true;btn.textContent="Calculating route…";
  try{
    const raw=await Promise.all([start,...stops].map(geocode));
    let order=raw.map((_,i)=>i);
    if($("optimize").checked&&raw.length>2){const matrix=await distanceMatrix(raw);order=twoOpt(nearestNeighbor(matrix),matrix)}
    const ordered=order.map(i=>raw[i]);
    const route=await roadRoute(ordered);
    const efficiency=Number($("efficiency").value),price=Number($("fuelPrice").value);
    if(!(efficiency>0)||!(price>=0))throw new Error("Enter valid fuel efficiency and fuel price.");
    const litres=route.distance/efficiency,cost=litres*price;
    latestTrip={createdAt:new Date().toISOString(),points:ordered,distance:route.distance,duration:route.duration,litres,cost,efficiency,price};
    drawMap(ordered,route.geometry);
    $("distance").textContent=`${route.distance.toFixed(1)} km`;$("duration").textContent=fmtDuration(route.duration);$("fuel").textContent=`${litres.toFixed(2)} L`;$("cost").textContent=`PKR ${cost.toFixed(0)}`;
    $("routeOrder").innerHTML="";ordered.slice(1).forEach((p,i)=>{const li=document.createElement("li");li.textContent=p.name;$("routeOrder").append(li)});
    $("results").classList.remove("hidden");$("results").scrollIntoView({behavior:"smooth",block:"nearest"});toast("Your route is ready.");
  }catch(e){toast(e.message||"Something went wrong.");console.error(e)}
  finally{btn.disabled=false;btn.innerHTML='Find best route <span>→</span>'}
}
$("planBtn").onclick=planJourney;
$("useLocation").onclick=()=>{if(!navigator.geolocation){toast("Location is not available in this browser.");return}navigator.geolocation.getCurrentPosition(async pos=>{try{const {latitude,longitude}=pos.coords;const r=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`);const d=await r.json();$("start").value=d.display_name||`${latitude}, ${longitude}`}catch{$("start").value=`${pos.coords.latitude}, ${pos.coords.longitude}`}},()=>toast("Could not access your location."))};

function getHistory(){return JSON.parse(localStorage.getItem("rw_history")||"[]")}
function saveHistory(){localStorage.setItem("rw_history",JSON.stringify(getHistory()))}
function renderHistory(){
  const list=$("historyList"),history=getHistory();list.innerHTML="";
  if(!history.length){list.innerHTML='<div class="empty-state">Your saved journeys will appear here.</div>';return}
  history.forEach((trip,index)=>{const card=document.createElement("div");card.className="history-card";const title=document.createElement("b");title.textContent=`${trip.points[0].name} → ${trip.points.length-1} stops`;const detail=document.createElement("p");detail.textContent=`${new Date(trip.createdAt).toLocaleString()} · ${trip.distance.toFixed(1)} km · PKR ${trip.cost.toFixed(0)}`;const view=document.createElement("button");view.textContent="Load journey";view.onclick=()=>{ $("start").value=trip.points[0].name;$("stops").innerHTML="";trip.points.slice(1).forEach(p=>addStop(p.name));latestTrip=trip;toast("Journey details loaded. Select Find best route to refresh the map.")};const del=document.createElement("button");del.textContent="Delete";del.style.marginLeft="7px";del.onclick=()=>{const h=getHistory();h.splice(index,1);localStorage.setItem("rw_history",JSON.stringify(h));renderHistory()};card.append(title,detail,view,del);list.append(card)})
}
$("saveTrip").onclick=async()=>{if(!latestTrip)return;const history=getHistory();history.unshift(latestTrip);localStorage.setItem("rw_history",JSON.stringify(history.slice(0,30)));renderHistory();if(API_BASE){try{await fetch(`${API_BASE}/api/journeys`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(latestTrip)})}catch(e){console.warn(e)}}toast("Journey saved in this browser.")};
$("clearHistory").onclick=()=>{if(confirm("Delete all saved journeys from this browser?")){localStorage.removeItem("rw_history");renderHistory()}};
renderHistory();

$("accountBtn").onclick=()=>{if(localStorage.getItem("rw_user")){if(confirm("Sign out of RouteWise AI?")){localStorage.removeItem("rw_user");$("accountBtn").textContent="Sign in"}}else{$("authDialog").showModal()}};
function setAuthMode(mode){authMode=mode;$("authTitle").textContent=mode==="login"?"Welcome back":"Create your account";$("authSubmit").textContent=mode==="login"?"Sign in":"Create account";$("nameLabel").classList.toggle("hidden",mode==="login");$("authName").classList.toggle("hidden",mode==="login");$("authName").required=mode==="register";$("authSwitch").innerHTML=mode==="login"?'New here? <a href="#" id="toggleAuth">Create an account</a>':'Already registered? <a href="#" id="toggleAuth">Sign in</a>';$("toggleAuth").onclick=e=>{e.preventDefault();setAuthMode(authMode==="login"?"register":"login")}}
setAuthMode("login");
$("authForm").onsubmit=async e=>{e.preventDefault();const email=$("authEmail").value.trim().toLowerCase(),password=$("authPassword").value;let users=JSON.parse(localStorage.getItem("rw_users")||"{}");
  if(authMode==="register"){if(users[email]){toast("An account with this email already exists.");return}users[email]={name:$("authName").value.trim(),password};localStorage.setItem("rw_users",JSON.stringify(users))}
  else if(!users[email]||users[email].password!==password){toast("Email or password is incorrect.");return}
  localStorage.setItem("rw_user",JSON.stringify({email,name:users[email].name}));$("accountBtn").textContent=users[email].name||"Account";$("authDialog").close();toast(authMode==="login"?"Signed in.":"Account created.")
};

function assistantReply(q){
  const s=q.toLowerCase();
  if(!latestTrip)return "Plan a journey first, and I can explain its route, estimated duration and fuel cost.";
  if(s.includes("fuel")||s.includes("cost")||s.includes("price"))return `For the current planned route of ${latestTrip.distance.toFixed(1)} km, estimated fuel use is ${latestTrip.litres.toFixed(2)} litres. At PKR ${latestTrip.price.toFixed(2)} per litre, the estimated fuel cost is PKR ${latestTrip.cost.toFixed(0)}. This uses your entered vehicle efficiency of ${latestTrip.efficiency} km/L.`;
  if(s.includes("time")||s.includes("duration")||s.includes("long"))return `The road-routing service estimates about ${fmtDuration(latestTrip.duration)} of driving for ${latestTrip.distance.toFixed(1)} km. This is not a live-traffic guarantee; actual time may differ.`;
  if(s.includes("order")||s.includes("optimiz")||s.includes("stop"))return `The current recommended order is: ${latestTrip.points.slice(1).map((p,i)=>`${i+1}. ${p.name}`).join("; ")}. The app uses Nearest Neighbor and 2-opt heuristics over road-distance estimates; this is practical but may not be the globally shortest possible order.`;
  if(s.includes("distance")||s.includes("route"))return `Your current route covers approximately ${latestTrip.distance.toFixed(1)} km and takes ${fmtDuration(latestTrip.duration)} according to OSRM road-route estimates.`;
  return "I can help explain your planned route, stop order, estimated distance, journey time or fuel expenses. Try asking: “How much will fuel cost?”";
}
$("chatForm").onsubmit=async e=>{e.preventDefault();const q=$("chatInput").value.trim();if(!q)return;const add=(text,cls)=>{const d=document.createElement("div");d.className=`bubble ${cls}`;d.textContent=text;$("chatMessages").append(d);$("chatMessages").scrollTop=$("chatMessages").scrollHeight};add(q,"user");$("chatInput").value="";add(assistantReply(q),"bot")};
