// server.js - Enhanced Socket.io server for "Quyền Lực Kinh Tế" V2.5
const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
app.use(express.static(path.join(__dirname, 'public')));

console.log('Serving static from /public on port', PORT);

let rooms = {}; // roomId -> room object

function createRoom(roomId, hostId) {
  rooms[roomId] = {
    host: hostId,
    players: {}, // socketId -> {name, role, team}
    phase: 'lobby',
    usedEvents: [],
    state: {
      scores: { 
        gdp: 50,           // GDP Quốc gia
        efficiency: 50,    // Hiệu quả sản xuất
        stability: 50,     // Ổn định vĩ mô
        trust: 50,         // Niềm tin xã hội
        energy: 50         // Năng lượng & hạ tầng
      }
    }
  };
}

function assignRoles(room) {
  const teams = ['NhaNuoc','TapDoan','DanChuyenGia'];
  const playerIds = Object.keys(room.players);
  // shuffle playerIds
  for (let i = playerIds.length -1; i>0; i--){ const j = Math.floor(Math.random()*(i+1)); [playerIds[i], playerIds[j]] = [playerIds[j], playerIds[i]]; }
  let ti = 0;
  for (let pid of playerIds) {
    const team = teams[ti % teams.length];
    room.players[pid].team = team;
    // Assign specific roles based on team
    const roles = {
      'NhaNuoc': ['Bộ trưởng', 'Thứ trưởng', 'Cán bộ chính sách', 'Thanh tra viên'],
      'TapDoan': ['Chủ tịch EVN', 'Giám đốc PVN', 'CEO VNPT', 'Trưởng phòng KD'],
      'DanChuyenGia': ['Nhà báo', 'Chuyên gia KT', 'Đại diện người dân', 'Nhà nghiên cứu']
    };
    const teamRoles = roles[team];
    room.players[pid].role = teamRoles[Math.floor(Math.random() * teamRoles.length)];
    ti++;
  }
}

io.on('connection', (socket) => {
  console.log('socket connected', socket.id);
  
  socket.on('createRoom', (data, cb) => {
    const roomId = Math.random().toString(36).slice(2,8).toUpperCase();
    createRoom(roomId, socket.id);
    rooms[roomId].players[socket.id] = { name: data.name || 'Player', role: null, team: null, ready: false };
    socket.join(roomId);
    cb({ ok:true, roomId });
    io.to(roomId).emit('roomUpdatePublic', publicRoomView(rooms[roomId]));
  });

  socket.on('joinRoom', (data, cb) => {
    const roomId = data.roomId;
    if (!rooms[roomId]) return cb({ ok:false, error:'Room not found' });
    if (Object.keys(rooms[roomId].players).length >= 30) return cb({ ok:false, error:'Room full (30 players max)' });
    rooms[roomId].players[socket.id] = { name: data.name || 'Player', role: null, team: null, ready:false };
    socket.join(roomId);
    cb({ ok:true });
    io.to(roomId).emit('roomUpdatePublic', publicRoomView(rooms[roomId]));
  });

  socket.on('startGame', (data, cb) => {
    const roomId = data.roomId;
    const room = rooms[roomId];
    if (!room) return cb({ ok:false, error: 'Room not found' });
    if (room.phase !== 'lobby') return cb({ ok:false, error: 'Game already started' });
    
    // Only host can start the game
    if (room.host !== socket.id) {
      return cb({ ok:false, error: 'Only host can start the game' });
    }
    
    assignRoles(room);
    room.phase = 'event';
    room.currentEvent = 0;
    room.eventHistory = [];
    
    // send private info to each player so they know their team/role
    for (let sid of Object.keys(room.players)) {
      io.to(sid).emit('privateInfo', { team: room.players[sid].team, role: room.players[sid].role, playersCount: Object.keys(room.players).length });
    }
    io.to(roomId).emit('gameStartedPublic', publicRoomView(room));
    startEventPhase(roomId);
    cb({ ok:true });
  });

  socket.on('chat', (data) => {
    const room = rooms[data.roomId];
    if (!room) return;
    const sender = room.players[socket.id];
    const payload = { id: socket.id, name: sender.name, team: sender.team, text: data.text, target: data.target };
    if (data.target === 'team') {
      for (let sid of Object.keys(room.players)) {
        if (room.players[sid].team === sender.team) {
          io.to(sid).emit('chatMessage', payload);
        }
      }
    } else {
      io.to(data.roomId).emit('chatMessage', payload);
    }
  });

  socket.on('chooseAction', (data, cb) => {
    const room = rooms[data.roomId];
    if (!room) return cb({ ok:false });
    if (!room.teamVotes) room.teamVotes = {};
    const team = room.players[socket.id].team;
    if (!room.teamVotes[team]) room.teamVotes[team] = {};
    room.teamVotes[team][socket.id] = data.actionId;
    io.to(data.roomId).emit('voteUpdatePublic', { teamVotesSummary: summarizeTeamVotes(room.teamVotes) });
    cb({ ok:true });
  });

  socket.on('endRound', (data) => {
    const room = rooms[data.roomId];
    if (!room) return;
    finalizeRound(data.roomId);
  });

  socket.on('leaveRoom', (data) => {
    const roomId = data.roomId;
    if (!rooms[roomId]) return;
    delete rooms[roomId].players[socket.id];
    socket.leave(roomId);
    io.to(roomId).emit('roomUpdatePublic', publicRoomView(rooms[roomId]));
  });

  // Nhà nước chọn định hướng sơ bộ
  socket.on('stateDecision', (data) => {
    const { roomId, choice } = data;
    const room = rooms[roomId];
    if (!room || !room.players[socket.id] || room.players[socket.id].faction !== 'NhaNuoc') return;
    
    room.stateDecision = choice;
    io.to(roomId).emit('stateDecisionMade', { 
      choice, 
      playerName: room.players[socket.id].name 
    });
  });
  
  // Tập đoàn lobby (kín)
  socket.on('lobby', (data) => {
    const { roomId, target, promise } = data;
    const room = rooms[roomId];
    if (!room || !room.players[socket.id] || room.players[socket.id].faction !== 'TapDoan') return;
    
    room.lobbyActions[socket.id] = { target, promise, lobbyist: room.players[socket.id].name };
    
    // Có cơ hội bị Dân phát hiện (20% chance)
    if (Math.random() < 0.2) {
      room.lobbyDetected = true;
      io.to(roomId).emit('lobbyDetected', { 
        lobbyist: room.players[socket.id].name,
        target 
      });
    }
    
    socket.emit('lobbyConfirmed');
  });
  
  // Dân có thể cố gắng phát hiện lobby
  socket.on('detectLobby', (data) => {
    const { roomId } = data;
    const room = rooms[roomId];
    if (!room || !room.players[socket.id] || room.players[socket.id].faction !== 'DanChuyenGia') return;
    
    // 30% chance phát hiện nếu có lobby
    if (Object.keys(room.lobbyActions).length > 0 && Math.random() < 0.3) {
      room.lobbyDetected = true;
      const lobbyAction = Object.values(room.lobbyActions)[0];
      io.to(roomId).emit('lobbyDetected', { 
        detector: room.players[socket.id].name,
        lobbyist: lobbyAction.lobbyist
      });
    }
  });

  // Enhanced voting with weighted power
  socket.on('vote', (data) => {
    const { roomId, choice } = data;
    const room = rooms[roomId];
    if (!room || !room.players[socket.id]) return;
    
    room.votes[socket.id] = choice;
    socket.emit('voteConfirmed', { choice });
    
    // Check if all players voted
    const totalPlayers = Object.keys(room.players).length;
    const totalVotes = Object.keys(room.votes).length;
    
    if (totalVotes === totalPlayers) {
      finalizeWeightedRound(roomId);
    }
  });

  socket.on('disconnect', () => {
    for (let roomId of Object.keys(rooms)) {
      if (rooms[roomId].players[socket.id]) {
        delete rooms[roomId].players[socket.id];
        io.to(roomId).emit('roomUpdatePublic', publicRoomView(rooms[roomId]));
      }
    }
    console.log('socket disconnected', socket.id);
  });
});

function summarizeTeamVotes(teamVotes) {
  const summary = {};
  for (let team of Object.keys(teamVotes||{})) {
    summary[team] = Object.values(teamVotes[team]).length;
  }
  return summary;
}

function publicRoomView(room) {
  // produce a sanitized view for public broadcast (no individual teams/roles)
  const players = Object.values(room.players).map(p=> ({ name: p.name }));
  return { host: room.host, players, phase: room.phase, state: room.state };
}

// Enhanced Event Engine with 3-logic system
function startEventPhase(roomId) {
  const room = rooms[roomId];
  if (!room) return;
  
  const eventDatabase = [
    {
      id: 1,
      title: 'EVN đề xuất tăng giá điện',
      desc: 'EVN cần tăng giá điện 8% để bù chi phí đầu tư năng lượng tái tạo.',
      options: {
        A: 'Tăng giá tối đa, lợi nhuận cao cho doanh nghiệp.',
        B: 'Giữ giá, ngân sách trợ cấp.',
        C: 'Tăng giá từ từ, hỗ trợ hộ nghèo.'
      },
      impacts: {
        A: { gdp: 3, efficiency: 4, stability: -2, trust: -4, energy: 3 },
        B: { gdp: -2, efficiency: -1, stability: 4, trust: 3, energy: -2 },
        C: { gdp: 1, efficiency: 1, stability: 2, trust: 1, energy: 1 }
      }
    },
    {
      id: 2,
      title: 'PVN phát hiện mỏ dầu mới',
      desc: 'Petrovietnam tìm thấy trữ lượng dầu khí lớn ngoài khơi, cần quyết định khai thác.',
      options: {
        A: 'Khai thác tối đa, xuất khẩu.',
        B: 'Khai thác thận trọng, ưu tiên an ninh năng lượng.',
        C: 'Hợp tác công-tư, công nghệ xanh.'
      },
      impacts: {
        A: { gdp: 5, efficiency: 3, stability: -1, trust: -2, energy: 4 },
        B: { gdp: 1, efficiency: 1, stability: 3, trust: 2, energy: 2 },
        C: { gdp: 3, efficiency: 2, stability: 1, trust: 1, energy: 3 }
      }
    },
    {
      id: 3,
      title: 'VNPT triển khai mạng 5G',
      desc: 'VNPT đề xuất đầu tư lớn cho hạ tầng 5G, cạnh tranh với Viettel.',
      options: {
        A: 'Mở cửa cạnh tranh, tư nhân tham gia.',
        B: 'Nhà nước độc quyền, kiểm soát an ninh.',
        C: 'Liên doanh công-tư, kiểm soát hợp lý.'
      },
      impacts: {
        A: { gdp: 2, efficiency: 4, stability: 1, trust: 1, energy: 2 },
        B: { gdp: -1, efficiency: 2, stability: 2, trust: 1, energy: 3 },
        C: { gdp: 1, efficiency: 3, stability: 2, trust: 2, energy: 2 }
      }
    },
    {
      id: 4,
      title: 'EVN lỗ lớn, đề xuất Nhà nước bù lỗ',
      desc: 'EVN báo lỗ lớn do chi phí đầu vào tăng, đề xuất Nhà nước bù lỗ.',
      options: {
        A: 'Nhà nước bù lỗ toàn bộ.',
        B: 'EVN tự tái cấu trúc, cắt giảm chi phí.',
        C: 'Chia sẻ gánh nặng, tăng giá một phần, cắt giảm chi phí.'
      },
      impacts: {
        A: { gdp: -3, efficiency: -2, stability: 4, trust: 2, energy: 0 },
        B: { gdp: 1, efficiency: 3, stability: -2, trust: 0, energy: 0 },
        C: { gdp: 0, efficiency: 1, stability: 1, trust: 1, energy: 0 }
      }
    },
    {
      id: 5,
      title: 'Độc quyền viễn thông bị phản đối',
      desc: 'Dư luận phản đối VNPT độc quyền viễn thông.',
      options: {
        A: 'Giữ độc quyền, bảo vệ an ninh.',
        B: 'Mở cửa cho tư nhân cạnh tranh.',
        C: 'Tăng giám sát, minh bạch, từng bước mở cửa.'
      },
      impacts: {
        A: { gdp: 0, efficiency: -2, stability: 2, trust: -3, energy: 0 },
        B: { gdp: 2, efficiency: 3, stability: -2, trust: 2, energy: 0 },
        C: { gdp: 1, efficiency: 1, stability: 1, trust: 1, energy: 0 }
      }
    },
    {
      id: 2,
      title: 'PVN phát hiện mỏ dầu mới', 
      desc: 'Petrovietnam tìm thấy trữ lượng dầu khí lớn ngoài khơi, cần quyết định khai thác',
      options: {
        A: 'Ưu tiên thị trường: Khai thác nhanh, bán giá cao → Lợi nhuận lớn, rủi ro môi trường',
        B: 'Ưu tiên nhà nước: Khai thác thận trọng, kiểm soát chặt → An toàn, chậm phát triển', 
        C: 'Giải pháp dung hòa: Hợp tác công-tư, công nghệ xanh → Cân bằng lợi ích'
      },
      impacts: {
        A: { gdp: +5, efficiency: +3, stability: -1, trust: -2, energy: +4 },
        B: { gdp: +1, efficiency: +1, stability: +3, trust: +2, energy: +2 },
        C: { gdp: +3, efficiency: +2, stability: +1, trust: +1, energy: +3 }
      }
    },
    {
      id: 3,
      title: 'VNPT triển khai mạng 5G',
      desc: 'VNPT đề xuất đầu tư 2 tỷ USD cho hạ tầng 5G, cạnh tranh với Viettel',
      options: {
        A: 'Ưu tiên thị trường: Mở cửa cho tư nhân, cạnh tranh tự do → Hiệu quả cao, mất kiểm soát',
        B: 'Ưu tiên nhà nước: VNPT độc quyền, ngân sách hỗ trợ → An ninh mạng, tốn kém', 
        C: 'Giải pháp dung hòa: Liên doanh công-tư có kiểm soát → Cân bằng lợi ích'
      },
      impacts: {
        A: { gdp: +2, efficiency: +4, stability: +1, trust: +1, energy: +2 },
        B: { gdp: -1, efficiency: +2, stability: +2, trust: +1, energy: +3 },
        C: { gdp: +1, efficiency: +3, stability: +2, trust: +2, energy: +2 }
      }
    }
  ];
  
  // Select random event that hasn't been used
  const availableEvents = eventDatabase.filter(e => !room.usedEvents.includes(e.id));
  let selectedEvents = availableEvents.length > 0 ? availableEvents : eventDatabase;
  
  if (availableEvents.length === 0) {
    // Reset used events if all have been used
    room.usedEvents = [];
  }
  
  room.currentEvent = (room.currentEvent || 0);
  const ev = selectedEvents[room.currentEvent % selectedEvents.length];
  room.usedEvents.push(ev.id);
  
  room.phase = 'discussion';
  room.currentEventObj = ev;
  room.votes = {};
  room.teamVotes = {};
  room.timeline = {
    phase: 'internal', // internal -> public -> state_decision -> lobby -> voting
    timeLeft: 60 // 60s internal discussion (tăng thời gian thảo luận)
  };
  
  // Initialize phase-specific data
  room.stateDecision = null; // Nhà nước chọn định hướng
  room.lobbyActions = {}; // Tập đoàn lobby
  room.lobbyDetected = false; // Dân có phát hiện lobby không
  
  io.to(roomId).emit('newEventPublic', { event: ev, state: room.state, playersCount: Object.keys(room.players).length });
  
  // Enhanced timeline with power dynamics
  // 1. 60s internal discussion
  setTimeout(() => {
    room.timeline.phase = 'public';
    room.timeline.timeLeft = 40;
    io.to(roomId).emit('phaseChange', { phase: 'public', timeLeft: 40 });
  }, 60000);
  
  // 2. 40s public discussion
  setTimeout(() => {
    room.timeline.phase = 'state_decision';
    room.timeline.timeLeft = 20;
    io.to(roomId).emit('phaseChange', { phase: 'state_decision', timeLeft: 20 });
  }, 100000);
  
  // 3. 20s Nhà nước chọn định hướng
  setTimeout(() => {
    room.timeline.phase = 'lobby';
    room.timeline.timeLeft = 15;
    io.to(roomId).emit('phaseChange', { phase: 'lobby', timeLeft: 15 });
  }, 120000);
  
  // 4. 15s Tập đoàn lobby
  setTimeout(() => {
    room.phase = 'voting';
    room.timeline.phase = 'voting';
    room.timeline.timeLeft = 20;
    io.to(roomId).emit('phaseChange', { phase: 'voting', timeLeft: 20 });
  }, 135000);
  
  // 5. 20s voting then results
  setTimeout(() => {
    finalizeWeightedRound(roomId);
  }, 155000);
}

// New weighted voting system with power dynamics
function finalizeWeightedRound(roomId) {
  const room = rooms[roomId];
  if (!room) return;
  
  // Power weights: Nhà nước 40%, Tập đoàn 35%, Dân 25% (có thể thay đổi theo thưởng/phạt)
  if (!room.powerWeights) {
    room.powerWeights = {
      'NhaNuoc': 0.40,
      'TapDoan': 0.35,
      'DanChuyenGia': 0.25
    };
  }
  // Copy để dùng cho vòng này
  const powerWeights = { ...room.powerWeights };
  
  // Calculate faction decisions
  const factionDecisions = {};
  for (let faction of ['NhaNuoc','TapDoan','DanChuyenGia']) {
    const factionVotes = {};
    let totalFactionVotes = 0;
    
    // Count votes by faction
    for (let playerId of Object.keys(room.votes)) {
      if (room.players[playerId] && room.players[playerId].faction === faction) {
        const vote = room.votes[playerId];
        factionVotes[vote] = (factionVotes[vote] || 0) + 1;
        totalFactionVotes++;
      }
    }
    
    // Determine faction majority
    if (totalFactionVotes === 0) {
      factionDecisions[faction] = 'C'; // Default compromise
    } else {
      factionDecisions[faction] = Object.keys(factionVotes).reduce((a,b) => 
        factionVotes[a] >= factionVotes[b] ? a : b
      );
    }
  }
  
  // Calculate weighted scores
  const weightedScores = { A: 0, B: 0, C: 0 };
  for (let faction of Object.keys(factionDecisions)) {
    const decision = factionDecisions[faction];
    weightedScores[decision] += powerWeights[faction];
  }
  
  // Apply lobby effects
  let lobbyPenalty = 0;
  if (room.lobbyDetected) {
    // Tập đoàn mất 10% quyền lực nếu bị phát hiện lobby (áp dụng cho vòng này)
    weightedScores[factionDecisions.TapDoan] -= 0.10;
    lobbyPenalty = 0.10;
  }

  // --- Thưởng/phạt quyền lực cho vòng sau ---
  // Lưu lại quyền lực cũ để hiển thị
  room.lastPowerWeights = { ...room.powerWeights };
  // Nhà nước: Nếu ổn định hoặc tin cậy < 20, quyền lực -10% vòng sau
  if (room.state.scores.stability < 20 || room.state.scores.trust < 20) {
    room.powerWeights.NhaNuoc = Math.max(0, room.powerWeights.NhaNuoc - 0.10);
  }
  // Tập đoàn: Nếu hiệu quả < 20, quyền lực -10% vòng sau
  if (room.state.scores.efficiency < 20) {
    room.powerWeights.TapDoan = Math.max(0, room.powerWeights.TapDoan - 0.10);
  }
  // Dân chuyên gia: Nếu tin cậy < 20, quyền lực +10% vòng sau
  if (room.state.scores.trust < 20) {
    room.powerWeights.DanChuyenGia = Math.min(1, room.powerWeights.DanChuyenGia + 0.10);
  }
  // Đảm bảo tổng không vượt quá 1
  const total = room.powerWeights.NhaNuoc + room.powerWeights.TapDoan + room.powerWeights.DanChuyenGia;
  if (total > 1) {
    // Tỉ lệ lại cho chuẩn 1
    room.powerWeights.NhaNuoc /= total;
    room.powerWeights.TapDoan /= total;
    room.powerWeights.DanChuyenGia /= total;
  }
  
  // Determine winner
  const winningOption = Object.keys(weightedScores).reduce((a,b) => 
    weightedScores[a] >= weightedScores[b] ? a : b
  );
  
  // Store results for display
  room.lastFactionDecisions = factionDecisions;
  room.lastWeightedScores = weightedScores;
  room.lastWinningOption = winningOption;
  room.lastLobbyPenalty = lobbyPenalty;
  
  // Enhanced Economy Engine - apply impacts
  const impacts = room.currentEventObj.impacts[winningOption] || {};
  const oldScores = { ...room.state.scores };
  
  for (let indicator of Object.keys(impacts)) {
    const change = impacts[indicator];
    room.state.scores[indicator] = Math.max(0, Math.min(100, (room.state.scores[indicator] || 50) + change));
  }
  
  // Check for crisis situations
  const crisisWarnings = checkForCrisis(room.state.scores, oldScores);
  
  room.eventHistory = room.eventHistory || [];
  room.eventHistory.push({
    event: room.currentEventObj, 
    factionDecisions, 
    weightedScores,
    winningOption,
    impacts,
    state: JSON.parse(JSON.stringify(room.state)),
    warnings: crisisWarnings,
    lobbyDetected: room.lobbyDetected,
    stateDecision: room.stateDecision
  });
  
  room.currentEvent = (room.currentEvent || 0) + 1;
  
  io.to(roomId).emit('roundResultPublic', { 
    factionDecisions, 
    weightedScores,
    winningOption,
    impacts,
    state: room.state, 
    history: room.eventHistory,
    warnings: crisisWarnings,
    lobbyDetected: room.lobbyDetected,
    lobbyPenalty: lobbyPenalty,
    lastPowerWeights: room.lastPowerWeights
  });
  
  // Check end conditions - 10 events as per document
  if (room.currentEvent >= 10) {
    room.phase = 'ended';
    const winner = calculateWinner(room.state.scores);
    const quote = getRandomQuote();
    const finalAnalysis = getFinalAnalysis(room.state.scores);
    
    io.to(roomId).emit('gameEndedPublic', { 
      state: room.state, 
      history: room.eventHistory, 
      winner: winner,
      quote: quote,
      analysis: finalAnalysis
    });
    return;
  }
  
  // Reset phase-specific data for next round
  room.stateDecision = null;
  room.lobbyActions = {};
  room.lobbyDetected = false;
  room.votes = {};
  room.phase = 'event-break';
  
  // Next event after delay
  setTimeout(() => { 
    startEventPhase(roomId); 
  }, 15000);
}

// Legacy function redirect  
function finalizeRound(roomId) {
  return finalizeWeightedRound(roomId);
}

function checkForCrisis(currentScores, previousScores) {
  const warnings = [];
  
  // Economic crisis conditions
  if (currentScores.gdp < 20) {
    warnings.push("⚠️ Nguy cơ khủng hoảng kinh tế - GDP quá thấp!");
  }
  
  if (currentScores.stability < 20) {
    warnings.push("⚠️ Bất ổn xã hội nghiêm trọng - Cần can thiệp khẩn cấp!");
  }
  
  if (currentScores.trust < 20) {
    warnings.push("⚠️ Khủng hoảng niềm tin - Chính phủ mất uy tín!");
  }
  
  if (currentScores.energy < 20) {
    warnings.push("⚠️ Khủng hoảng năng lượng - Nguy cơ thiếu điện trầm trọng!");
  }
  
  // Special combinations
  if (currentScores.gdp < 30 && currentScores.trust < 30) {
    warnings.push("🔥 Khủng hoảng kép: Kinh tế suy thoái + Mất niềm tin dân!");
  }
  
  if (currentScores.gdp > 80 && currentScores.efficiency > 80 && currentScores.stability > 70) {
    warnings.push("🎉 Mô hình nhà nước điều tiết thành công - Kinh tế phát triển bền vững!");
  }
  
  return warnings;
}

function calculateWinner(scores) {
  const { gdp, efficiency, stability, trust, energy } = scores;
  
  // Enhanced scoring system based on document logic
  const teamScores = {
    'Nhà Nước': stability + trust,
    'Tập Đoàn': gdp + efficiency + energy,
    'Dân & Chuyên Gia': trust + stability
  };
  
  // Special victory conditions
  if (stability >= 70 && trust >= 60) return 'Nhà Nước';
  if (gdp >= 70 && efficiency >= 60) return 'Tập Đoàn'; 
  if (trust >= 70 && stability >= 50) return 'Dân & Chuyên Gia';
  if (gdp < 20 || stability < 20) return 'Khủng Hoảng Kinh Tế';
  
  // Otherwise, highest total score wins
  return Object.keys(teamScores).reduce((a, b) => teamScores[a] > teamScores[b] ? a : b);
}

function getFinalAnalysis(scores) {
  const { gdp, efficiency, stability, trust, energy } = scores;
  const average = (gdp + efficiency + stability + trust + energy) / 5;
  
  if (average >= 70) {
    return "Kinh tế ổn định - Mô hình tập đoàn nhà nước vận hành hiệu quả theo cơ chế thị trường";
  } else if (average >= 50) {
    return "Tình hình trung bình - Cần cải cách để tăng hiệu quả và niềm tin xã hội";
  } else if (average >= 30) {
    return "Nhiều thách thức - Mâu thuẫn giữa hiệu quả kinh tế và công bằng xã hội cần giải quyết";
  } else {
    return "Khủng hoảng nghiêm trọng - Cần cải cách căn bản vai trò tập đoàn nhà nước";
  }
}

function getRandomQuote() {
  const quotes = [
    "Khi quyền lực kinh tế tập trung vào tay Nhà nước, điều quan trọng không phải là sở hữu, mà là cơ chế vận hành theo quy luật thị trường.",
    "Tập đoàn nhà nước không phải là độc quyền, mà là công cụ điều tiết vĩ mô trong tay người dân.",
    "Hiệu quả kinh tế và công bằng xã hội không đối lập, mà bổ sung cho nhau trong nền kinh tế thị trường định hướng XHCN.",
    "Vai trò của nhà nước không phải là thay thế thị trường, mà là tạo ra một thị trường hoạt động hiệu quả và công bằng.",
    "Trong nền kinh tế toàn cầu, sức mạnh quốc gia không chỉ đo bằng GDP mà còn bằng khả năng kiểm soát các ngành then chốt.",
    "Mâu thuẫn giữa lợi nhuận và phúc lợi xã hội là động lực phát triển của nền kinh tế thị trường định hướng xã hội chủ nghĩa."
  ];
  return quotes[Math.floor(Math.random() * quotes.length)];
}

server.listen(PORT, ()=>{ console.log('Enhanced Server listening on', PORT); });