const STORAGE_KEYS = {
  PROFILES: 'azadbei_profiles_v2',
  ACTIVE_ID: 'azadbei_active_profile_id_v2',
  UNLOCKED_IDS: 'azadbei_unlocked_profile_ids_v2',
  FIREBASE_URL: 'https://azadbei-games-default-rtdb.europe-west1.firebasedatabase.app'
};

const GAME_NAMES = ['MemoFruit', 'Rangli Topishmoq', '15 Puzzle'];

function createEmptyGameStats() {
  return {
    'MemoFruit': { plays: 0, bestAttempts: null, bestTimeSec: null, lastAttempts: 0, lastTimeSec: 0 },
    'Rangli Topishmoq': { plays: 0, bestFoundColors: 0, lastFoundColors: 0 },
    '15 Puzzle': { plays: 0, bestMoves: null, bestTimeSec: null, lastMoves: 0, lastTimeSec: 0 }
  };
}

function createEmptyHistories() {
  return {
    'MemoFruit': [],
    'Rangli Topishmoq': [],
    '15 Puzzle': []
  };
}

function formatDurationMMSS(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function hashPassword(password) {
  const str = String(password || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function validateNickname(rawName) {
  const clean = String(rawName || '').trim();
  if (clean.length < 4) {
    return { ok: false, error: "Profil nomi kamida 4 ta belgidan iborat bo'lishi kerak." };
  }
  if (clean.length > 20) {
    return { ok: false, error: "Profil nomi 20 ta belgidan oshmasligi kerak." };
  }
  if (!/^[A-Za-z0-9_]+$/.test(clean) || !/[A-Za-z]/.test(clean)) {
    return { ok: false, error: "Profil nomi faqat ingliz harflari (A-Z, a-z), raqam va '_' dan iborat bo'lishi shart." };
  }
  return { ok: true, value: clean };
}

function normalizeProfile(p) {
  const stats = createEmptyGameStats();
  if (p && p.gameStats && typeof p.gameStats === 'object') {
    GAME_NAMES.forEach(g => {
      if (p.gameStats[g]) stats[g] = { ...stats[g], ...p.gameStats[g] };
    });
  }

  const histories = createEmptyHistories();
  if (p && p.gameHistories && typeof p.gameHistories === 'object') {
    GAME_NAMES.forEach(g => {
      if (Array.isArray(p.gameHistories[g])) {
        histories[g] = p.gameHistories[g].slice(0, 10);
      }
    });
  }

  return {
    id: p.id,
    name: p.name,
    passwordHash: p.passwordHash || '',
    avatarColor: p.avatarColor || '#f97316',
    createdAt: p.createdAt || new Date().toISOString(),
    gamesPlayed: Number(p.gamesPlayed) || 0,
    gameStats: stats,
    history: Array.isArray(p.history) ? p.history.slice(0, 10) : [],
    gameHistories: histories
  };
}

function getNormalizedGameHistories(profile) {
  const norm = normalizeProfile(profile || {});
  return norm.gameHistories;
}

function getProfiles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PROFILES);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(normalizeProfile) : [];
  } catch (e) {
    return [];
  }
}

function saveProfiles(profiles) {
  localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles.map(normalizeProfile)));
}

function getUnlockedProfileIds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.UNLOCKED_IDS);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function markProfileUnlocked(profileId) {
  if (!profileId) return;
  const ids = getUnlockedProfileIds();
  if (!ids.includes(profileId)) {
    ids.push(profileId);
    localStorage.setItem(STORAGE_KEYS.UNLOCKED_IDS, JSON.stringify(ids));
  }
}

function logoutSession() {
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
}

function getAuthenticatedProfile() {
  const activeId = localStorage.getItem(STORAGE_KEYS.ACTIVE_ID);
  if (!activeId) return null;
  const unlocked = getUnlockedProfileIds();
  if (!unlocked.includes(activeId)) return null;
  const profile = getProfiles().find(p => p.id === activeId) || null;
  return profile ? normalizeProfile(profile) : null;
}

function createProfile(name, password, avatarColor = '#f97316') {
  const check = validateNickname(name);
  if (!check.ok) return { ok: false, error: check.error };

  const pass = String(password || '');
  if (pass.length < 4) {
    return { ok: false, error: "Parol kamida 4 ta belgidan iborat bo'lishi kerak." };
  }

  const profiles = getProfiles();
  const exists = profiles.some(p => p.name.toLowerCase() === check.value.toLowerCase());
  if (exists) {
    return { ok: false, error: "Bu nomli profil allaqachon mavjud. Boshqa nom tanlang yoki 'Profilga kirish' orqali kiring." };
  }

  const newProfile = normalizeProfile({
    id: 'user_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
    name: check.value,
    passwordHash: hashPassword(pass),
    avatarColor: avatarColor || '#f97316',
    createdAt: new Date().toISOString(),
    gamesPlayed: 0,
    gameStats: createEmptyGameStats(),
    history: [],
    gameHistories: createEmptyHistories()
  });

  profiles.push(newProfile);
  saveProfiles(profiles);
  localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, newProfile.id);
  markProfileUnlocked(newProfile.id);
  syncProfileToCloud(newProfile);
  return { ok: true, profile: newProfile };
}

function loginWithCredentials(name, password) {
  const cleanName = String(name || '').trim().toLowerCase();
  const passHash = hashPassword(password || '');
  const profiles = getProfiles();
  const found = profiles.find(p => p.name.toLowerCase() === cleanName);
  if (!found) return { ok: false, error: "Bunday profil topilmadi." };
  if (found.passwordHash && found.passwordHash !== passHash) {
    return { ok: false, error: "Parol noto'g'ri." };
  }
  localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, found.id);
  markProfileUnlocked(found.id);
  return { ok: true, profile: found };
}

function loginProfile(name, password) {
  return loginWithCredentials(name, password);
}

function updateActiveProfileSettings({ newName, newColor, currentPassword, newPassword }) {
  const active = getAuthenticatedProfile();
  if (!active) return { ok: false, error: "Sessiya topilmadi." };

  const profiles = getProfiles();
  const idx = profiles.findIndex(p => p.id === active.id);
  if (idx === -1) return { ok: false, error: "Profil topilmadi." };

  const target = profiles[idx];

  if (newName !== undefined) {
    const check = validateNickname(newName);
    if (!check.ok) return { ok: false, error: check.error };
    const dup = profiles.some(p => p.id !== target.id && p.name.toLowerCase() === check.value.toLowerCase());
    if (dup) return { ok: false, error: "Bu profil nomi band. Boshqa nom tanlang." };
    target.name = check.value;
  }

  if (newColor) target.avatarColor = newColor;

  if (newPassword) {
    if (target.passwordHash && target.passwordHash !== hashPassword(currentPassword)) {
      return { ok: false, error: "Joriy parol noto'g'ri kiritildi." };
    }
    if (String(newPassword).length < 4) {
      return { ok: false, error: "Yangi parol kamida 4 ta belgidan iborat bo'lishi kerak." };
    }
    target.passwordHash = hashPassword(newPassword);
  }

  profiles[idx] = target;
  saveProfiles(profiles);
  syncProfileToCloud(target);
  return { ok: true, profile: target };
}

function recordGameResult(payload = {}) {
  const active = getAuthenticatedProfile();
  if (!active) return null;

  const game = payload.game;
  if (!GAME_NAMES.includes(game)) return null;

  const profiles = getProfiles();
  const idx = profiles.findIndex(p => p.id === active.id);
  if (idx === -1) return null;

  const profile = profiles[idx];
  const stats = profile.gameStats[game];

  let summaryText = payload.details || '';
  let badgeText = '';
  let prevBestText = '';
  let isNewRecord = false;

  if (game === 'MemoFruit') {
    const attempts = Math.max(0, Math.floor(Number(payload.attempts) || 0));
    const timeSec = Math.max(0, Math.floor(Number(payload.timeSec) || 0));
    const hadPrev = stats.bestAttempts !== null && stats.bestAttempts !== undefined;
    if (hadPrev) {
      prevBestText = `${stats.bestAttempts} urinish · ${formatDurationMMSS(stats.bestTimeSec)}`;
    }
    stats.lastAttempts = attempts;
    stats.lastTimeSec = timeSec;
    if (!hadPrev) {
      stats.bestAttempts = attempts;
      stats.bestTimeSec = timeSec;
      isNewRecord = true;
    } else if (attempts < stats.bestAttempts || (attempts === stats.bestAttempts && timeSec < (stats.bestTimeSec ?? 999999))) {
      stats.bestAttempts = attempts;
      stats.bestTimeSec = timeSec;
      isNewRecord = true;
    }
    badgeText = `${attempts} urinish · ${formatDurationMMSS(timeSec)}`;
    if (!summaryText) summaryText = badgeText;
  } else if (game === 'Rangli Topishmoq') {
    const foundColors = Math.max(0, Math.floor(Number(payload.foundColors) || 0));
    const hadPrev = (stats.plays || 0) > 0;
    if (hadPrev) {
      prevBestText = `${stats.bestFoundColors || 0} ta rang`;
    }
    stats.lastFoundColors = foundColors;
    if (!hadPrev) {
      stats.bestFoundColors = foundColors;
      isNewRecord = foundColors > 0;
    } else if (foundColors > (stats.bestFoundColors || 0)) {
      stats.bestFoundColors = foundColors;
      isNewRecord = true;
    }
    badgeText = `${foundColors} ta rang`;
    if (!summaryText) summaryText = `${foundColors} ta rang topildi`;
  } else if (game === '15 Puzzle') {
    const moves = Math.max(0, Math.floor(Number(payload.moves) || 0));
    const timeSec = Math.max(0, Math.floor(Number(payload.timeSec) || 0));
    const hadPrev = stats.bestMoves !== null && stats.bestMoves !== undefined;
    if (hadPrev) {
      prevBestText = `${stats.bestMoves} yurish · ${formatDurationMMSS(stats.bestTimeSec)}`;
    }
    stats.lastMoves = moves;
    stats.lastTimeSec = timeSec;
    if (!hadPrev) {
      stats.bestMoves = moves;
      stats.bestTimeSec = timeSec;
      isNewRecord = true;
    } else if (moves < stats.bestMoves || (moves === stats.bestMoves && timeSec < (stats.bestTimeSec ?? 999999))) {
      stats.bestMoves = moves;
      stats.bestTimeSec = timeSec;
      isNewRecord = true;
    }
    badgeText = `${moves} yurish · ${formatDurationMMSS(timeSec)}`;
    if (!summaryText) summaryText = badgeText;
  }

  const latest = (profile.history && profile.history[0]) || null;
  if (
    latest &&
    latest.game === game &&
    latest.summary === summaryText &&
    latest.playedAt &&
    (Date.now() - new Date(latest.playedAt).getTime()) < 2500
  ) {
    return { profile, entry: latest, isNewRecord: Boolean(latest.isNewRecord), prevBestText: latest.prevBestText || '' };
  }

  stats.plays = (stats.plays || 0) + 1;
  profile.gamesPlayed = (profile.gamesPlayed || 0) + 1;

  const entry = {
    id: 'hist_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    game,
    summary: summaryText,
    badge: badgeText,
    isNewRecord,
    prevBestText,
    playedAt: new Date().toISOString()
  };

  profile.history = [entry, ...(profile.history || [])].slice(0, 10);
  profile.gameHistories[game] = [entry, ...(profile.gameHistories[game] || [])].slice(0, 10);

  profiles[idx] = profile;
  saveProfiles(profiles);
  syncProfileToCloud(profile);
  return { profile, entry, isNewRecord, prevBestText };
}

function clearActiveProfileHistory() {
  const active = getAuthenticatedProfile();
  if (!active) return;
  const profiles = getProfiles();
  const idx = profiles.findIndex(p => p.id === active.id);
  if (idx === -1) return;

  profiles[idx].gamesPlayed = 0;
  profiles[idx].gameStats = createEmptyGameStats();
  profiles[idx].history = [];
  profiles[idx].gameHistories = createEmptyHistories();

  saveProfiles(profiles);
  syncProfileToCloud(profiles[idx]);
}

function deleteProfileFromCloud(profileId) {
  if (!STORAGE_KEYS.FIREBASE_URL || !profileId) return;
  fetch(`${STORAGE_KEYS.FIREBASE_URL}/profiles/${encodeURIComponent(profileId)}.json`, {
    method: 'DELETE'
  }).catch(() => {});
}

function deleteProfile(profileId, password = '') {
  const profiles = getProfiles();
  const target = profiles.find(p => p.id === profileId);
  if (!target) return { ok: false, error: "Profil topilmadi." };
  if (target.passwordHash && target.passwordHash !== hashPassword(password)) {
    return { ok: false, error: "Parol noto'g'ri." };
  }
  const filtered = profiles.filter(p => p.id !== profileId);
  saveProfiles(filtered);
  if (localStorage.getItem(STORAGE_KEYS.ACTIVE_ID) === profileId) {
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
  }
  deleteProfileFromCloud(profileId);
  return { ok: true };
}

function buildLeaderboardBundle(rawProfiles) {
  const active = getAuthenticatedProfile();
  const activeId = active ? active.id : null;
  const profiles = (Array.isArray(rawProfiles) ? rawProfiles : []).map(normalizeProfile);

  const memoPlayers = profiles.filter(p => p.gameStats['MemoFruit'].bestAttempts !== null);
  memoPlayers.sort((a, b) => {
    const sa = a.gameStats['MemoFruit'];
    const sb = b.gameStats['MemoFruit'];
    if (sa.bestAttempts !== sb.bestAttempts) return sa.bestAttempts - sb.bestAttempts;
    return (sa.bestTimeSec || 999999) - (sb.bestTimeSec || 999999);
  });
  const memoList = memoPlayers.map((p, idx) => {
    const s = p.gameStats['MemoFruit'];
    return {
      rank: idx + 1,
      id: p.id,
      name: p.name,
      avatarColor: p.avatarColor || '#f97316',
      metricText: `${s.bestAttempts} urinish · ${formatDurationMMSS(s.bestTimeSec)}`,
      subText: '',
      isCurrentUser: p.id === activeId
    };
  });

  const rangPlayers = profiles.filter(p => (p.gameStats['Rangli Topishmoq'].bestFoundColors || 0) > 0);
  rangPlayers.sort((a, b) => (b.gameStats['Rangli Topishmoq'].bestFoundColors || 0) - (a.gameStats['Rangli Topishmoq'].bestFoundColors || 0));
  const rangList = rangPlayers.map((p, idx) => {
    const s = p.gameStats['Rangli Topishmoq'];
    return {
      rank: idx + 1,
      id: p.id,
      name: p.name,
      avatarColor: p.avatarColor || '#f97316',
      metricText: `${s.bestFoundColors || 0} ta rang`,
      subText: '',
      isCurrentUser: p.id === activeId
    };
  });

  const puzzlePlayers = profiles.filter(p => p.gameStats['15 Puzzle'].bestMoves !== null);
  puzzlePlayers.sort((a, b) => {
    const sa = a.gameStats['15 Puzzle'];
    const sb = b.gameStats['15 Puzzle'];
    if (sa.bestMoves !== sb.bestMoves) return sa.bestMoves - sb.bestMoves;
    return (sa.bestTimeSec || 999999) - (sb.bestTimeSec || 999999);
  });
  const puzzleList = puzzlePlayers.map((p, idx) => {
    const s = p.gameStats['15 Puzzle'];
    return {
      rank: idx + 1,
      id: p.id,
      name: p.name,
      avatarColor: p.avatarColor || '#f97316',
      metricText: `${s.bestMoves} yurish · ${formatDurationMMSS(s.bestTimeSec)}`,
      subText: '',
      isCurrentUser: p.id === activeId
    };
  });

  const memoRankMap = new Map(memoList.map(x => [x.id, x.rank]));
  const rangRankMap = new Map(rangList.map(x => [x.id, x.rank]));
  const puzzleRankMap = new Map(puzzleList.map(x => [x.id, x.rank]));

  const allScored = profiles.map(p => {
    const mf = p.gameStats['MemoFruit'];
    const rg = p.gameStats['Rangli Topishmoq'];
    const pz = p.gameStats['15 Puzzle'];
    const parts = [];
    let recordsCount = 0;
    let rankSum = 0;
    if (mf.bestAttempts !== null) {
      parts.push(`MF: ${mf.bestAttempts}u`);
      recordsCount++;
      rankSum += memoRankMap.get(p.id) || 999;
    }
    if ((rg.bestFoundColors || 0) > 0) {
      parts.push(`Rang: ${rg.bestFoundColors}`);
      recordsCount++;
      rankSum += rangRankMap.get(p.id) || 999;
    }
    if (pz.bestMoves !== null) {
      parts.push(`15P: ${pz.bestMoves}y`);
      recordsCount++;
      rankSum += puzzleRankMap.get(p.id) || 999;
    }
    return {
      p,
      recordsCount,
      rankSum,
      subText: parts.join(' · '),
      metricText: recordsCount > 0 ? `${recordsCount}/3 rekord` : ''
    };
  });

  allScored.sort((a, b) => {
    if (b.recordsCount !== a.recordsCount) return b.recordsCount - a.recordsCount;
    if (a.recordsCount > 0 && a.rankSum !== b.rankSum) return a.rankSum - b.rankSum;
    return String(a.p.name).localeCompare(String(b.p.name));
  });

  const allList = allScored.map((entry, idx) => ({
    rank: idx + 1,
    id: entry.p.id,
    name: entry.p.name,
    avatarColor: entry.p.avatarColor || '#f97316',
    metricText: entry.metricText,
    subText: entry.subText,
    isCurrentUser: entry.p.id === activeId
  }));

  const findMyRank = (list) => {
    const found = list.find(item => item.isCurrentUser);
    return found ? found.rank : null;
  };

  return {
    myRank: findMyRank(allList),
    list: allList,
    top10: allList.slice(0, 10),
    categories: {
      'all': { list: allList, myRank: findMyRank(allList) },
      'MemoFruit': { list: memoList, myRank: findMyRank(memoList) },
      'Rangli Topishmoq': { list: rangList, myRank: findMyRank(rangList) },
      '15 Puzzle': { list: puzzleList, myRank: findMyRank(puzzleList) }
    }
  };
}

function getLeaderboardData() {
  return buildLeaderboardBundle(getProfiles());
}

function syncProfileToCloud(profile) {
  if (!STORAGE_KEYS.FIREBASE_URL || !profile || !profile.id) return;
  fetch(`${STORAGE_KEYS.FIREBASE_URL}/profiles/${encodeURIComponent(profile.id)}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(normalizeProfile(profile))
  }).catch(() => {});
}

function syncAllLocalProfilesToCloud() {
  getProfiles().forEach(p => syncProfileToCloud(p));
}

async function fetchGlobalLeaderboardData() {
  const localBundle = getLeaderboardData();
  if (!STORAGE_KEYS.FIREBASE_URL) return localBundle;
  try {
    const res = await fetch(`${STORAGE_KEYS.FIREBASE_URL}/profiles.json`);
    if (!res.ok) return localBundle;
    const data = await res.json();
    if (!data || typeof data !== 'object') return localBundle;
    const mergedMap = new Map();
    Object.values(data).forEach(p => {
      if (p && p.id) mergedMap.set(p.id, normalizeProfile(p));
    });
    getProfiles().forEach(p => {
      if (p && p.id) mergedMap.set(p.id, normalizeProfile(p));
    });
    return buildLeaderboardBundle(Array.from(mergedMap.values()));
  } catch (e) {
    return localBundle;
  }
}

async function loginFromCloudOrLocal(name, password) {
  const localRes = loginWithCredentials(name, password);
  if (localRes.ok) return localRes;
  if (!STORAGE_KEYS.FIREBASE_URL) return localRes;
  try {
    const res = await fetch(`${STORAGE_KEYS.FIREBASE_URL}/profiles.json`);
    if (!res.ok) return localRes;
    const data = await res.json();
    if (!data || typeof data !== 'object') return localRes;
    const cleanName = String(name || '').trim().toLowerCase();
    const passHash = hashPassword(password || '');
    const cloudProfiles = Object.values(data).filter(p => p && p.id && p.name);
    const match = cloudProfiles.find(p => String(p.name).trim().toLowerCase() === cleanName);
    if (!match) return localRes;
    if (match.passwordHash && match.passwordHash !== passHash) {
      return { ok: false, error: "Parol noto'g'ri." };
    }
    const norm = normalizeProfile(match);
    const profiles = getProfiles();
    const existingIdx = profiles.findIndex(p => p.id === norm.id);
    if (existingIdx !== -1) profiles[existingIdx] = norm;
    else profiles.push(norm);
    saveProfiles(profiles);
    localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, norm.id);
    markProfileUnlocked(norm.id);
    return { ok: true, profile: norm };
  } catch (e) {
    return localRes;
  }
}
