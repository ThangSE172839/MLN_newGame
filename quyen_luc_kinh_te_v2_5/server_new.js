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
    if (!room) return cb({ ok:false });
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
      desc: 'EVN cần tăng giá điện 8% để bù chi phí đầu tư năng lượng tái tạo',
      options: {
        A: 'Ưu tiên thị trường: Tăng giá theo cung cầu → Hiệu quả kinh tế cao, người dân gánh nặng',
        B: 'Ưu tiên nhà nước: Giữ giá, ngân sách trợ cấp → Ổn định xã hội, áp lực tài chính',
        C: 'Giải pháp dung hòa: Tăng giá từ từ + hỗ trợ hộ nghèo → Cân bằng, phức tạp quản lý'
      },
      impacts: {
        A: { gdp: +3, efficiency: +4, stability: -2, trust: -4, energy: +3 },
        B: { gdp: -2, efficiency: -1, stability: +4, trust: +3, energy: -2 },
        C: { gdp: +1, efficiency: +1, stability: +2, trust: +1, energy: +1 }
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
    phase: 'internal', // internal -> public -> voting
    timeLeft: 30 // 30s internal discussion
  };
  
  io.to(roomId).emit('newEventPublic', { event: ev, state: room.state, playersCount: Object.keys(room.players).length });
  
  // Start timeline: 30s internal discussion
  setTimeout(() => {
    room.timeline.phase = 'public';
    room.timeline.timeLeft = 20;
    io.to(roomId).emit('phaseChange', { phase: 'public', timeLeft: 20 });
  }, 30000);
  
  // Then 20s public discussion
  setTimeout(() => {
    room.phase = 'voting';
    room.timeline.phase = 'voting';
    room.timeline.timeLeft = 15;
    io.to(roomId).emit('phaseChange', { phase: 'voting', timeLeft: 15 });
  }, 50000);
  
  // Finally 15s voting then results
  setTimeout(() => {
    finalizeRound(roomId);
  }, 65000);
}

function finalizeRound(roomId) {
  const room = rooms[roomId];
  if (!room) return;
  
  // Enhanced Vote Engine - compute majority per team, then overall result
  const teamActions = {};
  for (let team of ['NhaNuoc','TapDoan','DanChuyenGia']) {
    const votes = room.teamVotes && room.teamVotes[team] ? Object.values(room.teamVotes[team]) : [];
    if (votes.length === 0) {
      teamActions[team] = 'C'; // Default to compromise
    } else {
      const counts = {};
      for (let v of votes){ counts[v] = (counts[v]||0)+1; }
      let maxV = Object.keys(counts).reduce((a,b)=> counts[a]>=counts[b]?a:b);
      teamActions[team] = maxV;
    }
  }
  
  // Calculate overall winning option (most votes across all teams)
  const overallVotes = { A: 0, B: 0, C: 0 };
  for (let team of Object.keys(teamActions)) {
    const teamVoteCount = room.teamVotes && room.teamVotes[team] ? Object.keys(room.teamVotes[team]).length : 0;
    overallVotes[teamActions[team]] += teamVoteCount;
  }
  
  const winningOption = Object.keys(overallVotes).reduce((a,b) => overallVotes[a] >= overallVotes[b] ? a : b);
  
  // Handle tie case
  if (overallVotes.A === overallVotes.B && overallVotes.B === overallVotes.C) {
    winningOption = 'C'; // Default to compromise in tie
  }
  
  room.lastTeamActions = teamActions;
  room.lastWinningOption = winningOption;
  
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
    teamActions, 
    winningOption,
    impacts,
    state: JSON.parse(JSON.stringify(room.state)),
    warnings: crisisWarnings
  });
  
  room.currentEvent = (room.currentEvent || 0) + 1;
  
  io.to(roomId).emit('roundResultPublic', { 
    teamActions, 
    winningOption,
    impacts,
    state: room.state, 
    history: room.eventHistory,
    warnings: crisisWarnings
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
  
  // Next event after delay
  setTimeout(() => { 
    startEventPhase(roomId); 
  }, 15000);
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