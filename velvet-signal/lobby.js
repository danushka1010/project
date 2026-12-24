'use strict';
const $ = id => document.getElementById(id);
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const bytes = value => Array.from(new Uint8Array(value));
let registering = false, peer, conn, timer, started = false, queue = [];
const prefs = $('preferences');
const fields = [...prefs.querySelectorAll('input')];
const preferenceKey = field => 'velvet.graphics.' + field.id;
function displayValue(field) {
  if (field.type === 'range') field.nextElementSibling.value = field.value + ' %';
}
function persist(field) {
  displayValue(field);
  const value = field.type === 'range' ? field.value : Number(field.checked);
  localStorage.setItem(preferenceKey(field), String(value));
}
for (const field of fields) {
  const saved = localStorage.getItem(preferenceKey(field));
  if (saved !== null) {
    if (field.type === 'range') field.value = saved;
    else field.checked = saved === '1';
  }
  displayValue(field);
  field.oninput = () => persist(field);
}
$('graphics').onclick = () => prefs.showModal();
$('closePrefs').onclick = $('applyPrefs').onclick = () => prefs.close();
$('defaults').onclick = () => {
  for (const field of fields) {
    if (field.type === 'range') field.value = field.defaultValue;
    else field.checked = field.defaultChecked;
    persist(field);
  }
};
const cleanCode = value => value.toUpperCase().replace(/[\s-]/g,'').slice(0,6);
$('key').onpaste = event => {
  if (!event.clipboardData) return;
  event.preventDefault();
  $('key').value = cleanCode(event.clipboardData.getData('text'));
};
function screen(id, message = '') {
  $('graphics').hidden=id==='hold';
  for (const panel of ['login','hold','lobby']) $(panel).hidden = panel !== id;
  $('msg').textContent = message;
  $('user').textContent = sessionStorage.velvetUser || '';
}
function reset(text = '') {
  clearTimeout(timer);
  const previous = peer;
  peer = conn = null;
  previous?.destroy();
  screen('lobby',text);
}
$('toggle').onclick = () => {
  registering = !registering;
  $('submit').textContent = registering ? 'Зарегистрироваться' : 'Войти →';
  $('toggle').textContent = registering ? 'У меня уже есть профиль' : 'Создать профиль';
  $('pass').autocomplete = registering ? 'new-password' : 'current-password';
  $('msg').textContent = '';
};
$('auth').onsubmit = async e => {
  e.preventDefault();
  const name = $('name').value.trim(), id = 'velvet.account.'+name.toLowerCase();
  if (name.length < 2) return screen('login','Введите логин от двух символов.');
  $('submit').disabled = $('toggle').disabled = true;
  try {
    const record = JSON.parse(localStorage.getItem(id));
    if (!!record === registering) return screen('login',registering?'Этот логин занят.':'Создайте профиль в этом браузере.');
    const salt = record ? new Uint8Array(record.salt) : rand(16);
    const key = await crypto.subtle.importKey('raw',new TextEncoder().encode($('pass').value),'PBKDF2',false,['deriveBits']);
    const hash = bytes(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},key,256));
    if (record && hash.join() !== record.hash.join()) return screen('login','Неверный пароль.');
    if (!record) localStorage.setItem(id,JSON.stringify({salt:bytes(salt),hash}));
    $('pass').value = '';
    sessionStorage.velvetUser = name;
    screen('lobby');
  } catch {screen('login','Разрешите хранение данных сайта и используйте HTTPS.')}
  finally {$('submit').disabled = $('toggle').disabled = false}
};
$('logout').onclick = () => {delete sessionStorage.velvetUser;screen('login')};
$('cancel').onclick = () => reset();
$('copy').onclick = async () => {
  try {await navigator.clipboard.writeText($('code').textContent);$('copy').textContent='Скопировано'}
  catch {$('msg').textContent='Выделите и скопируйте код вручную.'}
};
window.party = {
  mode:'local',ended:false,
  get preferences(){
    return JSON.stringify(Object.fromEntries(fields.map(field =>
      [field.id, field.type === 'range' ? field.valueAsNumber : field.checked])));
  },
  get locked(){return document.pointerLockElement===$('game')},
  finish(){
    this.ended=true;
    $('game').classList.remove('playing');
    $('lockHint').hidden=true;
    if(this.locked) document.exitPointerLock();
  },
  send: s => {if(conn?.open)conn.send(s)},
  take: () => queue.shift() || '',
  back: reason => {
    sessionStorage.velvetMsg = reason;
    location.reload();
  }
};
async function launch(mode) {
  if(started)return;
  started = true;
  clearTimeout(timer);
  party.mode = mode;
  screen('hold');
  $('copy').hidden = true;
  $('code').textContent = '';
  $('info').textContent = 'Загрузка веранды…';
  $('cancel').onclick = () => party.back('');
  const canvas = $('game');
  try {
    const engine = new Engine({executable:'game',canvas,canvasResizePolicy:2,focusCanvas:true,
      onProgress:(a,b)=>{if(b)$('info').textContent='Загрузка веранды… '+Math.floor(a*100/b)+'%'}});
    await Promise.all([engine.init('game'),engine.preloadFile('game.pck?v=7','game.pck')]);
    await engine.start({args:['--main-pack','game.pck']});
    document.querySelector('main').hidden = true;
    canvas.hidden = false;
    canvas.focus();
    canvas.classList.add('playing');
    updateCapture();
    window.dispatchEvent(new Event('resize'));
  } catch (e) {$('info').textContent='Не удалось запустить Godot. Включите WebGL 2 и обновите страницу.';console.error(e)}
}
window.addEventListener('keydown', event => {
  if (event.key === 'Tab' && started && !$('game').hidden) event.preventDefault();
}, true);
function updateCapture(message=''){
  const hint=$('lockHint');
  hint.hidden=$('game').hidden || party.ended || party.locked;
  hint.textContent=message || (party.mode==='host' ? 'Щёлкните для управления камерой' : 'Щёлкните для захвата прицела · без выстрела');
}
function lockFailure(){
  updateCapture('Разрешите захват мыши в браузере и щёлкните ещё раз');
}
// The initial pointer move can contain the entire distance from the menu button.
let acceptMotionAt=Infinity;
window.addEventListener('pointermove',e=>{
  if(started && !party.ended && (!party.locked || performance.now()<acceptMotionAt)){
    e.stopImmediatePropagation();
  }
},true);
document.addEventListener('pointerlockchange',()=>{
  acceptMotionAt=party.locked ? performance.now()+120 : Infinity;
  updateCapture();
});
document.addEventListener('pointerlockerror',lockFailure);
// Consume the acquiring click before Godot sees a mouse button event.
$('game').addEventListener('mousedown',e=>{
  if(party.ended || party.locked)return;
  e.stopImmediatePropagation();
  e.preventDefault();
  if(e.button!==0)return;
  $('game').focus();
  try {
    const request=$('game').requestPointerLock();
    if(request)request.catch(lockFailure);
  } catch {lockFailure()}
},true);
function room(host,code) {
  const prefix='velvet019-v4-';
  screen('hold');
  $('info').textContent='Устанавливаем соединение…';
  $('copy').hidden=true;
  $('code').textContent='';
  const p = peer = new Peer(host ? prefix+code : undefined);
  const fail = text => {
    if(peer!==p || party.ended)return;
    if(started)party.back(text); else reset(text);
  };
  timer=setTimeout(()=>fail('Сеть недоступна. Попробуйте другую сеть.'),22000);
  p.on('error',e=>fail(e.type==='peer-unavailable'?'Комната не найдена. Проверьте код.':'Ошибка соединения. Попробуйте ещё раз.'));
  function link(c) {
    if(conn){c.on('open',()=>c.close());return}
    conn=c;
    c.on('close',()=>fail('Второй игрок покинул комнату.'));
    c.on('error',()=>fail('Связь прервана.'));
    c.on('data',s=>{
      if(typeof s!=='string'||s.length>5000)return;
      let a;
      try {a=JSON.parse(s)} catch {return}
      if(!Array.isArray(a))return;
      if(host) {
        if(a.length!==5||![a[0],a[1],a[3],a[4]].every(Number.isFinite)||typeof a[2]!=='boolean')return;
      } else {
        if(a.length!==99||!Number.isFinite(a[3])||a[3]<0||a[3]>1||!Number.isFinite(a[0])||typeof a[1]!=='boolean'||typeof a[2]!=='string')return;
        for(let i=4;i<99;i+=5)if(!a.slice(i,i+4).every(Number.isFinite)||!Number.isInteger(a[i+4])||a[i+4]<0||a[i+4]>5||a[i]<0||a[i]>94)return;
      }
      if(queue.length>2)queue.shift();
      queue.push(s);
    });
    c.on('open',()=>{if(peer===p)launch(host?'host':'guest')});
  }
  p.on('open',()=>{
    if(peer!==p)return;
    if(host) {
      clearTimeout(timer);
      $('info').textContent='Передайте код другу. Игра начнётся автоматически. Нажмите на экран для захвата мыши.';
      $('code').textContent=code;
      $('copy').hidden=false;
      $('copy').textContent='Скопировать код';
    } else link(p.connect(prefix+code,{reliable:true,serialization:'json'}));
  });
  if(host)p.on('connection',link);
}
$('host').onclick=()=>room(true,bytes(rand(6)).map(i=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[i%32]).join(''));
$('join').onsubmit=e=>{e.preventDefault();const code=cleanCode($('key').value);if(/^[A-Z2-9]{6}$/.test(code))room(false,code);else $('msg').textContent='Проверьте код комнаты.'};
$('local').onclick=()=>launch('local');
screen(sessionStorage.velvetUser?'lobby':'login',sessionStorage.velvetMsg);
delete sessionStorage.velvetMsg;
