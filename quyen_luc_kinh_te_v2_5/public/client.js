// client.js - enhanced client for Quyền Lực Kinh Tế prototype V2.5
const socket = io();
let currentRoom = null;
let myName = '';
let myTeam = null;
let myRole = null;

const nameInput = document.getElementById('nameInput');
const createBtn = document.getElementById('createBtn');
const joinBtn = document.getElementById('joinBtn');
const roomInput = document.getElementById('roomInput');
const lobbyInfo = document.getElementById('lobbyInfo');
const playerListDiv = document.getElementById('playerList');
const startBtn = document.getElementById('startBtn');

const screenLobby = document.getElementById('screen-lobby');
const screenGame = document.getElementById('screen-game');
const roomLabel = document.getElementById('roomLabel');
const phaseLabel = document.getElementById('phaseLabel');
const timerLabel = document.getElementById('timerLabel');
const scoresLabel = document.getElementById('scoresLabel');
const eventBox = document.getElementById('eventBox');
const mapBox = document.getElementById('mapBox');
const actionsList = document.getElementById('actionsList');
const chooseA = document.getElementById('chooseA');
const chooseB = document.getElementById('chooseB');
const chooseC = document.getElementById('chooseC');
const teamRole = document.getElementById('teamRole');
const yourTeam = document.getElementById('yourTeam');

const chatWindow = document.getElementById('chatWindow');
const chatInput = document.getElementById('chatInput');
const sendChat = document.getElementById('sendChat');
const tabGlobal = document.getElementById('tabGlobal');
const tabTeam = document.getElementById('tabTeam');
const playersPanel = document.getElementById('playersPanel');
let chatTarget = 'global';

const teamEmoji = { NhaNuoc:'🏛️', TapDoan:'⚡', DanChuyenGia:'👥' };
const teamNames = { 
  NhaNuoc:'Nhà Nước & Cơ quan quản lý', 
  TapDoan:'Tập đoàn kinh tế (EVN, PVN, VNPT)', 
  DanChuyenGia:'Người dân & Chuyên gia độc lập' 
};

createBtn.onclick = ()=>{
  myName = nameInput.value || 'Người Chơi';
  socket.emit('createRoom', { name: myName }, (res)=>{
    if (res.ok) { 
      currentRoom = res.roomId; 
      enterRoom(); 
      alert('Phòng tạo: ' + currentRoom + '\nBạn là Host - có thể bắt đầu game!');
    }
  });
};
joinBtn.onclick = ()=>{
  myName = nameInput.value || 'Người Chơi';
  const code = roomInput.value.trim().toUpperCase();
  socket.emit('joinRoom', { roomId: code, name: myName }, (res)=>{
    if (!res.ok) { alert(res.error||'Lỗi'); return; }
    currentRoom = code; enterRoom();
    // Show start button for anyone in lobby (temporary fix)
    setTimeout(() => {
      startBtn.classList.remove('hidden');
    }, 1000);
  });
};

startBtn.onclick = ()=>{
  if (!currentRoom) return;
  socket.emit('startGame', { roomId: currentRoom }, (res)=>{
    if (!res.ok) alert('Không thể bắt đầu');
  });
};

// Force start button for debugging  
const forceStartBtn = document.getElementById('forceStartBtn');
forceStartBtn.onclick = ()=>{
  if (!currentRoom) {
    alert('Bạn cần tạo hoặc join phòng trước!');
    return;
  }
  
  if (forceStartBtn.disabled) {
    alert('Chỉ có Host mới có thể bắt đầu game!');
    return;
  }
  
  socket.emit('startGame', { roomId: currentRoom }, (res)=>{
    if (!res.ok) alert('Không thể bắt đầu: ' + (res.error || 'Unknown error'));
    else alert('Game bắt đầu thành công!');
  });
};

function enterRoom(){
  screenLobby.classList.add('hidden');
  screenGame.classList.remove('hidden');
  roomLabel.innerText = 'Phòng: ' + currentRoom;
  
  addLocalChat('Hệ thống', 'Đã vào phòng ' + currentRoom + '. Chờ người chơi khác...');
  
  // Game controls visibility will be handled by roomUpdatePublic event
}

// Lưu thông tin phòng và tên khi join
function saveSession(roomId, name) {
  localStorage.setItem('roomId', roomId);
  localStorage.setItem('playerName', name);
}

// update public room view
socket.on('roomUpdatePublic', (room)=>{
  if (!currentRoom) return;
  lobbyInfo.innerText = 'Người chơi: ' + (room.players?room.players.map(p=>p.name).join(', '):'');
  // update small list in lobby
  playerListDiv.innerHTML = '<b>Người chơi trong phòng:</b><br/>' + (room.players?room.players.map(p=> '<div>'+p.name+'</div>').join(''):'(0)');
  
  // Only show start button for host
  const isHost = room.host === socket.id;
  const gameControls = document.getElementById('gameControls');
  const startBtn = document.getElementById('startBtn');
  const forceStartBtn = document.getElementById('forceStartBtn');
  
  if (currentRoom && room.phase === 'lobby') {
    if (gameControls) gameControls.style.display = 'block';
    
    if (isHost) {
      if (startBtn) startBtn.style.display = 'inline-block';
      if (forceStartBtn) forceStartBtn.innerText = '🎮 Bắt đầu Game (Host)';
    } else {
      if (startBtn) startBtn.style.display = 'none';
      if (forceStartBtn) forceStartBtn.innerText = '⏳ Chờ Host bắt đầu...';
      if (forceStartBtn) forceStartBtn.disabled = true;
    }
  }
  
  // Lưu thông tin phòng và tên khi join
  if (currentRoom && myName) {
    saveSession(currentRoom, myName);
  }
});

// receive private info: team & role and playersCount
socket.on('privateInfo', (data)=>{
  myTeam = data.team; myRole = data.role;
  teamRole.innerText = 'Vai trò: ' + myRole;
  yourTeam.innerHTML = `<strong>${teamNames[myTeam]}</strong> ${teamEmoji[myTeam]}`;
  addLocalChat('Hệ thống', `Bạn thuộc phe: ${teamNames[myTeam]} với vai trò ${myRole}`);
});

socket.on('gameStartedPublic', (room)=>{
  phaseLabel.innerText = 'Giai đoạn: Event';
  addLocalChat('Hệ thống', 'Game bắt đầu. Hãy thảo luận!');
  
  // Hide game controls when game starts
  const gameControls = document.getElementById('gameControls');
  if (gameControls) {
    gameControls.style.display = 'none';
  }
});

socket.on('newEventPublic', (data)=>{
  const event = data.event;
  eventBox.innerHTML = `
    <div class="event-header">
      <h3>${event.title}</h3>
      <p>${event.desc}</p>
    </div>
    <div class="event-options">
      <div class="option-card market">
        <strong>A - Ưu tiên thị trường:</strong><br>
        ${event.options.A}
      </div>
      <div class="option-card state">
        <strong>B - Ưu tiên nhà nước:</strong><br>
        ${event.options.B}
      </div>
      <div class="option-card compromise">
        <strong>C - Giải pháp dung hòa:</strong><br>
        ${event.options.C}
      </div>
    </div>
  `;
  updateScores(data.state.scores);
  phaseLabel.innerText = 'Giai đoạn: Thảo luận nội bộ (30s)';
  showActionsForTeam(myTeam, event);
  startTimer(30);
});

function showActionsForTeam(team, event){
  actionsList.innerHTML = `<h4>Lựa chọn của ${teamNames[team]}:</h4>`;
  chooseA.disabled = chooseB.disabled = chooseC.disabled = false;

  // Xác định đáp án ưu tiên
  let highlightA = '', highlightB = '', highlightC = '';
  if (team === 'NhaNuoc') highlightB = 'background: #ffe066; border: 2px solid #ffd700;';
  if (team === 'TapDoan') highlightA = 'background: #a0e7e5; border: 2px solid #00b4d8;';
  if (team === 'DanChuyenGia') highlightC = 'background: #b4f8c8; border: 2px solid #43aa8b;';

  // Hiển thị đáp án với nhãn nổi bật
  chooseA.innerHTML = `<strong>A:</strong> ${event.options.A} ${(highlightA ? '<span style="color:#00b4d8;font-weight:bold;">(Ưu tiên Tập đoàn)</span>' : '')}`;
  chooseA.style = highlightA;
  chooseB.innerHTML = `<strong>B:</strong> ${event.options.B} ${(highlightB ? '<span style="color:#ffd700;font-weight:bold;">(Ưu tiên Nhà nước)</span>' : '')}`;
  chooseB.style = highlightB;
  chooseC.innerHTML = `<strong>C:</strong> ${event.options.C} ${(highlightC ? '<span style="color:#43aa8b;font-weight:bold;">(Ưu tiên Dân chuyên gia)</span>' : '')}`;
  chooseC.style = highlightC;
}

chooseA.onclick = ()=> sendAction('A');
chooseB.onclick = ()=> sendAction('B');
chooseC.onclick = ()=> sendAction('C');

function sendAction(actionId){
  if (!currentRoom) return;
  socket.emit('chooseAction', { roomId: currentRoom, actionId }, (res)=>{
    if (!res.ok) alert('Lỗi gửi lựa chọn');
    else {
      addLocalChat('Hệ thống', 'Bạn đã chọn ' + actionId);
      playEventSound('vote');
    }
  });
}

socket.on('voteUpdatePublic', (data)=>{
  addLocalChat('Hệ thống', 'Tổng phiếu theo phe: ' + JSON.stringify(data.teamVotesSummary || {}));
});

socket.on('roundResultPublic', (data)=>{
  updateScores(data.state.scores);
  // Hiển thị quyền lực từng phe
  if(data.lastPowerWeights && data.weightedScores) {
    const pw = data.lastPowerWeights;
    addLocalChat('Hệ thống', `Quyền lực vòng này: Nhà nước ${(pw.NhaNuoc*100).toFixed(0)}%, Tập đoàn ${(pw.TapDoan*100).toFixed(0)}%, Dân chuyên gia ${(pw.DanChuyenGia*100).toFixed(0)}%`);
  }
  
  // Show enhanced weighted results
  const factionResults = data.factionDecisions ? Object.entries(data.factionDecisions)
    .map(([faction, choice]) => `${faction}: ${choice}`).join(', ') : 'N/A';
  
  const weightedScores = data.weightedScores ? Object.entries(data.weightedScores)
    .map(([option, score]) => `${option}: ${(score*100).toFixed(1)}%`).join(', ') : 'N/A';
  
  const lobbyInfo = data.lobbyDetected ? 
    `\n🚨 Lobby bị phát hiện! Tập đoàn bị phạt ${(data.lobbyPenalty*100).toFixed(1)}%` : '';
  
  const resultMsg = `
    🗳️ Kết quả bỏ phiếu có trọng số:
    🏛️ Quyết định các phe: ${factionResults}
    ⚖️ Điểm trọng số: ${weightedScores}
    📊 Phương án thắng: ${data.winningOption}${lobbyInfo}
    📈 Tác động: ${JSON.stringify(data.impacts)}
  `;
  addLocalChat('Hệ thống', resultMsg);
  
  // Show crisis warnings if any
  if (data.warnings && data.warnings.length > 0) {
    for (let warning of data.warnings) {
      addLocalChat('⚠️ CẢNH BÁO', warning);
    }
  }
  
  const h = document.getElementById('history');
  h.innerHTML = `
    <h4>📜 Lịch sử các quyết định:</h4>
    ${(data.history||[]).slice(-3).map(x=> `
      <div class="history-item">
        <strong>${x.event.title}</strong><br>
        Chọn: ${x.winningOption} | Tác động: ${JSON.stringify(x.impacts)}
      </div>
    `).join('')}
  `;
  
  playEventSound('result');
});

socket.on('gameEndedPublic', (data)=>{
  updateScores(data.state.scores);
  addLocalChat('Hệ thống', 'Trò chơi kết thúc!');
  showEnding(data.state.scores, data.winner, data.quote, data.analysis);
  playEndingMusic(data.state.scores);
});

// New timeline events
socket.on('phaseChange', (data) => {
  switch(data.phase) {
    case 'public':
      phaseLabel.innerText = 'Giai đoạn: Thảo luận công khai (20s)';
      addLocalChat('Hệ thống', '🌐 Chuyển sang thảo luận công khai - Thuyết phục các phe khác!');
      startTimer(20);
      break;
    case 'state_decision':
      phaseLabel.innerText = 'Giai đoạn: Nhà nước định hướng (15s)';
      addLocalChat('Hệ thống', '🏛️ Nhà nước chọn định hướng sơ bộ!');
      startTimer(15);
      showStateDecisionUI();
      break;
    case 'lobby':
      phaseLabel.innerText = 'Giai đoạn: Lobby tập đoàn (10s)';
      addLocalChat('Hệ thống', '🤝 Giai đoạn vận động hành lang: Tập đoàn có thể thuyết phục Nhà nước hoặc Dân chuyên gia để tăng lợi ích cho mình. Dân chuyên gia có thể bấm nút "Phát hiện lobby" để kiểm tra xem Tập đoàn có lobby bí mật hay không. Nếu phát hiện lobby, Tập đoàn sẽ bị giảm quyền lực!');
      startTimer(10);
      showLobbyUI();
      break;
    case 'voting':
      phaseLabel.innerText = 'Giai đoạn: Bỏ phiếu tổng hợp (15s)';
      addLocalChat('Hệ thống', '🗳️ Thời gian bỏ phiếu cuối cùng - Trọng số: Nhà nước 40%, Tập đoàn 35%, Dân 25%!');
      startTimer(15);
      playEventSound('vote');
      showVotingUI();
      break;
  }
});

let currentTimer = null;

function startTimer(seconds) {
  if (currentTimer) clearInterval(currentTimer);
  let timeLeft = seconds;
  timerLabel.style.color = '#222';
  currentTimer = setInterval(() => {
    const minutes = Math.floor(timeLeft / 60);
    const secs = timeLeft % 60;
    timerLabel.innerText = `${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    if (timeLeft <= 5) {
      timerLabel.style.color = '#d90429'; // Đỏ khi gần hết thời gian
    }
    if (timeLeft <= 0) {
      clearInterval(currentTimer);
      timerLabel.innerText = '00:00';
      timerLabel.style.color = '#222';
    }
    timeLeft--;
  }, 1000);
}

function showEnding(scores, winner, quote, analysis){
  addLocalChat('KẾT THÚC', 'Phe chiến thắng: ' + winner);
  
  // Create enhanced ending dashboard
  eventBox.innerHTML = `
    <div class="ending-dashboard">
      <h2>🏆 KẾT QUẢ CUỐI CÙNG</h2>
      <div class="winner">Phe chiến thắng: <strong>${winner}</strong></div>
      
      <div class="analysis">
        <h4>📊 Phân tích tổng thể:</h4>
        <p>${analysis}</p>
      </div>
      
      <div class="final-scores">
        <div class="score-bar">
          <span>💰 GDP:</span>
          <div class="bar"><div class="fill gdp" style="width: ${scores.gdp}%"></div></div>
          <span>${scores.gdp}</span>
        </div>
        <div class="score-bar">
          <span>⚙️ Hiệu quả:</span>
          <div class="bar"><div class="fill efficiency" style="width: ${scores.efficiency}%"></div></div>
          <span>${scores.efficiency}</span>
        </div>
        <div class="score-bar">
          <span>💡 Ổn định:</span>
          <div class="bar"><div class="fill stability" style="width: ${scores.stability}%"></div></div>
          <span>${scores.stability}</span>
        </div>
        <div class="score-bar">
          <span>❤️ Niềm tin:</span>
          <div class="bar"><div class="fill trust" style="width: ${scores.trust}%"></div></div>
          <span>${scores.trust}</span>
        </div>
        <div class="score-bar">
          <span>🔋 Năng lượng:</span>
          <div class="bar"><div class="fill energy" style="width: ${scores.energy}%"></div></div>
          <span>${scores.energy}</span>
        </div>
      </div>
      
      <div class="quote">
        <div class="quote-text">"${quote}"</div>
      </div>
      
      <div class="credits">
        <div class="logo">Nhóm 4 - Kinh tế chính trị Mác-Lênin</div>
        <div class="tagline">"Quyền lực kinh tế – Khi thị trường và nhà nước cùng định hình tương lai."</div>
      </div>
    </div>
  `;
  
  // Enhanced visual effects
  const colors = {
    'Nhà Nước': 'rgba(0,120,255,0.6)',
    'Tập Đoàn': 'rgba(255,140,0,0.6)', 
    'Dân & Chuyên Gia': 'rgba(0,200,100,0.6)',
    'Khủng Hoảng Kinh Tế': 'rgba(200,0,0,0.8)'
  };
  
  mapBox.style.boxShadow = `0 0 40px ${colors[winner] || 'rgba(100,100,100,0.5)'}`;
  
  // Stop timer
  if (currentTimer) clearInterval(currentTimer);
}

function updateScores(scores){
  scoresLabel.innerHTML = `
    <div class="score-item">💰 GDP: ${scores.gdp}</div>
    <div class="score-item">⚙️ Hiệu quả: ${scores.efficiency}</div>
    <div class="score-item">💡 Ổn định: ${scores.stability}</div>
    <div class="score-item">❤️ Niềm tin: ${scores.trust}</div>
    <div class="score-item">🔋 Năng lượng: ${scores.energy}</div>
  `;
  
  // Update map visualization based on economic health
  const avg = (scores.gdp + scores.stability + scores.trust) / 3;
  const r = Math.floor(200 * (100 - avg)/100);
  const g = Math.floor(120 * avg/100);
  const b = Math.floor(50 + avg/3);
  
  mapBox.style.background = `linear-gradient(180deg, rgb(${Math.min(255,r)},${Math.min(255,g)},${Math.min(255,b)}), #1a1a2e)`;
  mapBox.innerHTML = `
    <div class="map-overlay">
      <h4>Tình hình Kinh tế Việt Nam</h4>
      <div class="economic-status ${avg >= 60 ? 'good' : avg >= 40 ? 'medium' : 'poor'}">
        ${avg >= 60 ? '🟢 Tình hình tốt' : avg >= 40 ? '🟡 Tình hình trung bình' : '🔴 Cần cải thiện'}
      </div>
    </div>
  `;
}

// chat
function addLocalChat(sender, text, teamTag){
  const d = document.createElement('div');
  d.className = 'chatMsg';
  const tag = document.createElement('span');
  tag.className = 'tag ' + (teamTag||'global');
  tag.innerText = sender;
  d.appendChild(tag);
  const txt = document.createElement('span');
  txt.innerText = ' ' + text;
  d.appendChild(txt);
  chatWindow.appendChild(d);
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

sendChat.onclick = ()=>{
  const text = chatInput.value.trim();
  if (!text) return;
  socket.emit('chat', { roomId: currentRoom, text, target: chatTarget });
  chatInput.value = '';
};

socket.on('chatMessage', (msg)=>{
  addLocalChat(msg.name, msg.text, msg.team);
});

tabGlobal.onclick = ()=>{ chatTarget='global'; tabGlobal.classList.add('active'); tabTeam.classList.remove('active'); };
tabTeam.onclick = ()=>{ chatTarget='team'; tabTeam.classList.add('active'); tabGlobal.classList.remove('active'); };

// players panel update on public room update
socket.on('roomUpdatePublic', (room)=>{
  if (!currentRoom) return;
  const names = room.players?room.players.map(p=>p.name):[];
  playersPanel.innerHTML = '<b>Players:</b><br/>' + names.map(n=>`<div class="playerItem"><div class="avatar">🙂</div><div>${n}</div></div>`).join('');
});

// Enhanced audio system
let audioCtx = null;
let backgroundMusic = null;
let musicGain = null;

function ensureAudio(){ 
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    musicGain = audioCtx.createGain();
    musicGain.connect(audioCtx.destination);
    musicGain.gain.value = 0.1; // Low volume for background
  }
}

function startBackgroundMusic() {
  ensureAudio();
  if (backgroundMusic) return; // Already playing
  
  // Create ambient piano loop
  const frequencies = [
    261.63, 293.66, 329.63, 349.23, 392.00, 440.00, 493.88, 523.25, // C major scale
    220.00, 246.94, 277.18, 293.66, 329.63, 369.99, 415.30, 466.16  // Lower octave
  ];
  
  function playNote(freq, startTime, duration) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    
    osc.type = 'triangle'; // Softer piano-like sound
    osc.frequency.value = freq;
    
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(0.03, startTime + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.01, startTime + duration * 0.7);
    gain.gain.linearRampToValueAtTime(0, startTime + duration);
    
    osc.connect(gain);
    gain.connect(musicGain);
    
    osc.start(startTime);
    osc.stop(startTime + duration);
  }
  
  function createAmbientLoop() {
    const startTime = audioCtx.currentTime;
    const pattern = [0, 2, 4, 5, 7, 5, 4, 2]; // Simple melody pattern
    
    pattern.forEach((noteIndex, i) => {
      const freq = frequencies[noteIndex];
      const time = startTime + i * 0.8;
      playNote(freq, time, 1.2);
      
      // Add subtle harmonies
      if (i % 2 === 0) {
        playNote(freq * 0.5, time + 0.1, 0.8); // Lower octave
      }
    });
    
    // Schedule next loop
    setTimeout(createAmbientLoop, 6000);
  }
  
  createAmbientLoop();
  backgroundMusic = true;
}

function playEventSound(eventType = 'default') {
  ensureAudio();
  
  const soundEffects = {
    'vote': [440, 523, 659], // Ascending chord for voting
    'result': [523, 659, 784, 880], // Success sound for results
    'warning': [220, 207, 196], // Descending for warnings
    'default': [329, 392, 440] // Neutral sound
  };
  
  const frequencies = soundEffects[eventType] || soundEffects.default;
  let time = audioCtx.currentTime;
  
  frequencies.forEach((freq, i) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    
    osc.frequency.value = freq;
    osc.type = 'sine';
    
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.05, time + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.3);
    
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    
    osc.start(time);
    osc.stop(time + 0.3);
    
    time += 0.15;
  });
}

function playEndingMusic(scores){
  ensureAudio();
  const ctx = audioCtx;
  const master = ctx.createGain(); master.connect(ctx.destination); master.gain.value = 0.06;
  // choose melody based on winner (map to simple notes)
  let notes = [261.63,329.63,392.00]; // C E G default
  if (scores.stability>=70) notes = [523.25,440.00,392.00]; // upbeat
  else if (scores.evn>=100) notes = [130.81,164.81,196.00]; // ominous lower
  else if (scores.public_opinion>=80) notes = [392.00,440.00,493.88]; // bright
  else if (scores.expertise>=90) notes = [659.25,523.25,440.00]; // reflective
  else notes = [261.63,246.94,220.00];
  let t = ctx.currentTime;
  for (let i=0;i<8;i++){
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.value = notes[i%notes.length] * (i%2?1:0.5);
    const g = ctx.createGain(); g.gain.value = 0;
    osc.connect(g); g.connect(master);
    osc.start(t + i*0.4);
    g.gain.setValueAtTime(0, t + i*0.4);
    g.gain.linearRampToValueAtTime(0.06, t + i*0.4 + 0.05);
    g.gain.linearRampToValueAtTime(0.0, t + i*0.4 + 0.35);
    osc.stop(t + i*0.4 + 0.4);
  }
}

// Add cinematic intro
function showCinematicIntro() {
  const intro = document.createElement('div');
  intro.id = 'cinematic-intro';
  intro.innerHTML = `
    <div class="intro-content">
      <div class="logo-animation">
        <h1>QUYỀN LỰC KINH TẾ</h1>
        <div class="subtitle">Tập đoàn Nhà nước & Quyền lực thị trường</div>
      </div>
      <div class="context-text">
        <p>"Trong nền kinh tế Việt Nam, các tập đoàn nhà nước như EVN, PVN, VNPT giữ vai trò then chốt.</p>
        <p>Liệu họ là công cụ điều tiết vĩ mô hay một dạng độc quyền tự nhiên?"</p>
      </div>
      <div class="group-credit">Một sản phẩm học thuật của Nhóm 4 – Kinh tế chính trị Mác-Lênin</div>
      <button id="skipIntro">Bắt đầu trải nghiệm</button>
    </div>
  `;
  document.body.appendChild(intro);
  
  document.getElementById('skipIntro').onclick = () => {
    intro.remove();
    addLocalChat('Hệ thống', '🎮 Chào mừng đến với Quyền Lực Kinh Tế V2.5 - Nhóm 4');
    startBackgroundMusic();
  };
  
  // Auto-skip after 8 seconds
  setTimeout(() => {
    if (document.getElementById('cinematic-intro')) {
      document.getElementById('skipIntro').click();
    }
  }, 8000);
}

// Show intro on page load
window.addEventListener('load', showCinematicIntro);

// Phase-specific UI functions
function showStateDecisionUI() {
  if (myTeam === 'NhaNuoc') {
    const stateDecisionDiv = document.createElement('div');
    stateDecisionDiv.id = 'stateDecisionDiv';
    stateDecisionDiv.innerHTML = `
      <h3>🏛️ Chọn định hướng sơ bộ cho Nhà nước:</h3>
      <button onclick="makeStateDecision('A')" class="choice-btn state-choice">A - Thị trường</button>
      <button onclick="makeStateDecision('B')" class="choice-btn state-choice">B - Nhà nước</button>
      <button onclick="makeStateDecision('C')" class="choice-btn state-choice">C - Dung hòa</button>
    `;
    stateDecisionDiv.style.cssText = 'margin: 10px; padding: 15px; background: rgba(0,100,200,0.2); border-radius: 10px;';
    eventBox.appendChild(stateDecisionDiv);
  }
}

function showLobbyUI() {
  if (myTeam === 'TapDoan') {
    const lobbyDiv = document.createElement('div');
    lobbyDiv.id = 'lobbyDiv';
    lobbyDiv.innerHTML = `
      <h3>🤝 Lobby với các phe khác:</h3>
      <button onclick="lobbyAction('NhaNuoc', 'Hỗ trợ tài chính')" class="choice-btn lobby-choice">Lobby Nhà nước</button>
      <button onclick="lobbyAction('DanChuyenGia', 'Cam kết việc làm')" class="choice-btn lobby-choice">Lobby Dân chuyên gia</button>
      <p style="font-size: 0.8em; color: #ff6b6b;">⚠️ Có thể bị phát hiện!</p>
    `;
    lobbyDiv.style.cssText = 'margin: 10px; padding: 15px; background: rgba(200,100,0,0.2); border-radius: 10px;';
    eventBox.appendChild(lobbyDiv);
  } else if (myTeam === 'DanChuyenGia') {
    const detectDiv = document.createElement('div');
    detectDiv.id = 'detectDiv';
    detectDiv.innerHTML = `
      <h3>🔍 Phát hiện hoạt động lobby:</h3>
      <button onclick="detectLobby()" class="choice-btn detect-choice">Cố gắng phát hiện lobby</button>
      <p style="font-size: 0.8em; color: #4ecdc4;">💡 Có 30% cơ hội thành công</p>
    `;
    detectDiv.style.cssText = 'margin: 10px; padding: 15px; background: rgba(78,205,196,0.2); border-radius: 10px;';
    eventBox.appendChild(detectDiv);
  }
}

function showVotingUI() {
  // Remove phase-specific UIs
  const stateDiv = document.getElementById('stateDecisionDiv');
  const lobbyDiv = document.getElementById('lobbyDiv');
  const detectDiv = document.getElementById('detectDiv');
  if (stateDiv) stateDiv.remove();
  if (lobbyDiv) lobbyDiv.remove();
  if (detectDiv) detectDiv.remove();
  
  // Nếu người chơi có chức quyền cao thì hiện nút hoàn thành bỏ phiếu
  const highRoles = ['Bộ trưởng','Chủ tịch EVN','Nhà báo'];
  if (highRoles.includes(myRole)) {
    let finishBtn = document.getElementById('finishVoteBtn');
    if (!finishBtn) {
      finishBtn = document.createElement('button');
      finishBtn.id = 'finishVoteBtn';
      finishBtn.innerText = 'Hoàn thành bỏ phiếu cho phe';
      finishBtn.className = 'choice-btn';
      finishBtn.onclick = () => {
        socket.emit('endRound', { roomId: currentRoom });
        finishBtn.disabled = true;
      };
      actionsList.appendChild(finishBtn);
    }
  }
}

// Action functions
function makeStateDecision(choice) {
  socket.emit('stateDecision', { roomId: currentRoom, choice });
  document.getElementById('stateDecisionDiv').remove();
  addLocalChat('Bạn', `🏛️ Đã chọn định hướng: ${choice}`);
}

function lobbyAction(target, promise) {
  socket.emit('lobby', { roomId: currentRoom, target, promise });
  document.getElementById('lobbyDiv').remove();
  addLocalChat('Bạn', `🤝 Đã lobby với ${target}: ${promise}`);
}

function detectLobby() {
  socket.emit('detectLobby', { roomId: currentRoom });
  document.getElementById('detectDiv').remove();
  addLocalChat('Bạn', '🔍 Đang cố gắng phát hiện lobby...');
}

// New socket handlers for enhanced system
socket.on('stateDecisionMade', (data) => {
  addLocalChat('Hệ thống', `🏛️ ${data.playerName} (Nhà nước) đã chọn định hướng: ${data.choice}`);
});

socket.on('lobbyDetected', (data) => {
  if (data.detector) {
    addLocalChat('Hệ thống', `🚨 ${data.detector} phát hiện ${data.lobbyist} đang lobby!`);
  } else {
    addLocalChat('Hệ thống', `🚨 Hoạt động lobby của ${data.lobbyist} bị phát hiện!`);
  }
  playEventSound('warning');
});

socket.on('lobbyConfirmed', () => {
  addLocalChat('Bạn', '🤝 Hoạt động lobby đã được ghi nhận');
});

function setChatMode(mode) {
  // mode: 'global' hoặc 'team'
  if (mode === 'global') {
    tabGlobal.classList.add('active');
    tabTeam.classList.remove('active');
    chatWindow.classList.remove('team-chat');
    chatWindow.classList.add('global-chat');
    tabTeam.style.opacity = 0.5;
    tabGlobal.style.opacity = 1;
    chatWindow.innerHTML = '';
  } else {
    tabTeam.classList.add('active');
    tabGlobal.classList.remove('active');
    chatWindow.classList.remove('global-chat');
    chatWindow.classList.add('team-chat');
    tabGlobal.style.opacity = 0.5;
    tabTeam.style.opacity = 1;
    chatWindow.innerHTML = '';
  }
}

socket.on('phaseChange', (data) => {
  switch(data.phase) {
    case 'public':
      setChatMode('global');
      break;
    case 'internal':
      setChatMode('team');
      break;
    case 'state_decision':
      setChatMode('team');
      break;
    case 'lobby':
      setChatMode('team');
      break;
    case 'voting':
      setChatMode('global');
      break;
  }
});

// Khi load lại trang, tự động join lại nếu có session
window.addEventListener('load', () => {
  const savedRoom = localStorage.getItem('roomId');
  const savedName = localStorage.getItem('playerName');
  if (savedRoom && savedName) {
    roomInput.value = savedRoom;
    nameInput.value = savedName;
    socket.emit('joinRoom', { roomId: savedRoom, name: savedName }, (res) => {
      if (res.ok) {
        currentRoom = savedRoom;
        myName = savedName;
      }
    });
  }
});

