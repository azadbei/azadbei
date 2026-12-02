// Shared Single-Session Profile, Auth Gate, Password Protection, Score, Level, History & Firebase Global Leaderboard Manager
const FIREBASE_DB_URL = 'https://azadbei-games-default-rtdb.europe-west1.firebasedatabase.app';

const STORAGE_KEYS = {
  PROFILES: 'azadbei_game_profiles_v3',
  ACTIVE_ID: 'azadbei_active_profile_id_v3',
  UNLOCKED_IDS: 'azadbei_unlocked_profile_ids_v3',
  CLOUD_CACHE: 'azadbei_cloud_leaderboard_cache_v1'
};

function hashPassword(password) {
  const str = String(password || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function getLevelInfo(totalScore) {
  const score = Math.max(0, Number(totalScore) || 0);
  const step = 200;
  const level = Math.floor(score / step) + 1;
  const currentLevelMin = (level - 1) * step;
  const nextLevelMin = level * step;
  const progress = Math.min(100, Math.round(((score - currentLevelMin) / step) * 100));
  return {
    level,
    currentLevelMin,
    nextLevelMin,
    toNextLevel: nextLevelMin - score,
    progress
  };
}

function getProfiles() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PROFILES);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function saveProfiles(profiles) {
  localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
}

function getUnlockedIds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.UNLOCKED_IDS);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function markProfileUnlocked(id) {
  localStorage.setItem(STORAGE_KEYS.UNLOCKED_IDS, JSON.stringify([id]));
}

function lockProfileSession(id) {
  const ids = new Set(getUnlockedIds());
  if (id) {
    ids.delete(id);
  } else {
    ids.clear();
  }
  localStorage.setItem(STORAGE_KEYS.UNLOCKED_IDS, JSON.stringify(Array.from(ids)));
}

function logoutSession() {
  lockProfileSession();
  localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
}

function isProfileUnlocked(profile) {
  if (!profile) return false;
  if (!profile.passwordHash) return true;
  return getUnlockedIds().includes(profile.id);
}

function getAuthenticatedProfile() {
  const profiles = getProfiles();
  if (profiles.length === 0) return null;
  const activeId = localStorage.getItem(STORAGE_KEYS.ACTIVE_ID);
  if (!activeId) return null;
  const profile = profiles.find(p => p.id === activeId);
  if (!profile) return null;
  if (!isProfileUnlocked(profile)) return null;
  return profile;
}

function getActiveProfile() {
  return getAuthenticatedProfile();
}

// --- FIREBASE CLOUD LEADERBOARD SYNC ---
function buildPublicPlayerPayload(profile) {
  const totalScore = Math.max(0, Number(profile.totalScore) || 0);
  return {
    id: profile.id,
    name: String(profile.name || 'Player').slice(0, 28),
    avatarColor: profile.avatarColor || '#f97316',
    totalScore: totalScore,
    gamesPlayed: Math.max(0, Number(profile.gamesPlayed) || 0),
    level: getLevelInfo(totalScore).level,
    updatedAt: new Date().toISOString()
  };
}

async function syncProfileToCloud(profile) {
  if (!profile || !profile.id || !FIREBASE_DB_URL) return false;
  try {
    const payload = buildPublicPlayerPayload(profile);
    const res = await fetch(`${FIREBASE_DB_URL}/leaderboard/${encodeURIComponent(profile.id)}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function deleteProfileFromCloud(id) {
  if (!id || !FIREBASE_DB_URL) return false;
  try {
    const res = await fetch(`${FIREBASE_DB_URL}/leaderboard/${encodeURIComponent(id)}.json`, {
      method: 'DELETE'
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function syncAllLocalProfilesToCloud() {
  const profiles = getProfiles();
  for (const p of profiles) {
    await syncProfileToCloud(p);
  }
}

function loginWithCredentials(name, password) {
  const cleanName = String(name || '').trim().toLowerCase();
  const pass = String(password || '');
  if (!cleanName || !pass) {
    return { ok: false, error: "Profil nomi va parolni kiriting." };
  }

  const profiles = getProfiles();
  if (profiles.length === 0) {
    return { ok: false, error: "Hali birorta profil ochilmagan. Avval 'Yangi profil ochish' bo'limidan ro'yxatdan o'ting." };
  }

  const matched = profiles.find(p => String(p.name || '').trim().toLowerCase() === cleanName);

  if (!matched) {
    return { ok: false, error: "Bunday profil nomi topilmadi. Yangi profil ochishingiz mumkin." };
  }

  if (matched.passwordHash && matched.passwordHash !== hashPassword(pass)) {
    return { ok: false, error: "Parol noto'g'ri! Qayta urinib ko'ring." };
  }

  localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, matched.id);
  markProfileUnlocked(matched.id);
  syncProfileToCloud(matched);
  return { ok: true, profile: matched };
}

function createProfile(name, password, avatarColor = '#f97316') {
  const cleanName = String(name || '').trim();
  const pass = String(password || '');
  if (!cleanName) {
    return { ok: false, error: "Profil nomini kiriting." };
  }
  if (pass.length < 4) {
    return { ok: false, error: "Parol kamida 4 ta belgidan iborat bo'lishi kerak." };
  }

  const profiles = getProfiles();
  const duplicate = profiles.some(p => String(p.name || '').trim().toLowerCase() === cleanName.toLowerCase());
  if (duplicate) {
    return { ok: false, error: "Bu nomli profil allaqachon mavjud. Boshqa nom tanlang yoki 'Profilga kirish' orqali kiring." };
  }

  const newProfile = {
    id: 'user_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
    name: cleanName.slice(0, 28),
    passwordHash: hashPassword(pass),
    avatarColor: avatarColor || '#f97316',
    createdAt: new Date().toISOString(),
    totalScore: 0,
    gamesPlayed: 0,
    bestScores: {
      'MemoFruit': 0,
      'Rangli Topishmoq': 0,
      '15 Puzzle': 0
    },
    history: []
  };

  profiles.push(newProfile);
  saveProfiles(profiles);
  localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, newProfile.id);
  markProfileUnlocked(newProfile.id);
  syncProfileToCloud(newProfile);
  return { ok: true, profile: newProfile };
}

function updateActiveProfileSettings({ newName, newColor, currentPassword, newPassword }) {
  const active = getAuthenticatedProfile();
  if (!active) return { ok: false, error: "Sessiya topilmadi." };

  const profiles = getProfiles();
  const idx = profiles.findIndex(p => p.id === active.id);
  if (idx === -1) return { ok: false, error: "Profil topilmadi." };

  const target = profiles[idx];

  if (newName !== undefined) {
    const clean = String(newName || '').trim();
    if (!clean) return { ok: false, error: "Profil nomi bo'sh bo'lmasligi kerak." };
    const dup = profiles.some(p => p.id !== target.id && String(p.name || '').trim().toLowerCase() === clean.toLowerCase());
    if (dup) return { ok: false, error: "Bu profil nomi band. Boshqa nom tanlang." };
    target.name = clean.slice(0, 28);
  }

  if (newColor) {
    target.avatarColor = newColor;
  }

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

function deleteProfile(id, password) {
  let profiles = getProfiles();
  const target = profiles.find(p => p.id === id);
  if (!target) {
    return { ok: false, error: "Profil topilmadi." };
  }

  if (target.passwordHash && target.passwordHash !== hashPassword(password)) {
    return { ok: false, error: "Profilni o'chirish uchun parolingizni to'g'ri kiriting." };
  }

  profiles = profiles.filter(p => p.id !== id);
  saveProfiles(profiles);
  lockProfileSession(id);
  const currentId = localStorage.getItem(STORAGE_KEYS.ACTIVE_ID);
  if (currentId === id) {
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
  }
  deleteProfileFromCloud(id);
  return { ok: true };
}

function recordGameResult({ game, points, details }) {
  const active = getAuthenticatedProfile();
  if (!active) return null;

  const profiles = getProfiles();
  const idx = profiles.findIndex(p => p.id === active.id);
  if (idx === -1) return null;

  const safePoints = Math.max(0, Math.round(Number(points) || 0));
  const profile = profiles[idx];

  const latest = (profile.history && profile.history[0]) || null;
  if (
    latest &&
    latest.game === game &&
    latest.points === safePoints &&
    (latest.details || '') === (details || '') &&
    latest.playedAt &&
    (Date.now() - new Date(latest.playedAt).getTime()) < 3000
  ) {
    return { profile, entry: latest };
  }

  profile.totalScore = (profile.totalScore || 0) + safePoints;
  profile.gamesPlayed = (profile.gamesPlayed || 0) + 1;
  if (!profile.bestScores) profile.bestScores = {};
  if (!profile.bestScores[game] || safePoints > profile.bestScores[game]) {
    profile.bestScores[game] = safePoints;
  }

  const entry = {
    id: 'hist_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    game: game,
    points: safePoints,
    details: details || '',
    playedAt: new Date().toISOString()
  };

  profile.history = [entry, ...(profile.history || [])].slice(0, 100);
  profiles[idx] = profile;
  saveProfiles(profiles);
  syncProfileToCloud(profile);
  return { profile, entry };
}

function clearActiveProfileHistory() {
  const active = getAuthenticatedProfile();
  if (!active) return;
  const profiles = getProfiles();
  const idx = profiles.findIndex(p => p.id === active.id);
  if (idx === -1) return;
  profiles[idx].history = [];
  profiles[idx].totalScore = 0;
  profiles[idx].gamesPlayed = 0;
  profiles[idx].bestScores = {
    'MemoFruit': 0,
    'Rangli Topishmoq': 0,
    '15 Puzzle': 0
  };
  saveProfiles(profiles);
  syncProfileToCloud(profiles[idx]);
}

function formatLeaderboardEntries(entriesList, isCloud = false) {
  const active = getAuthenticatedProfile();
  const sorted = entriesList
    .slice()
    .sort((a, b) => {
      const diff = (Number(b.totalScore) || 0) - (Number(a.totalScore) || 0);
      if (diff !== 0) return diff;
      return (Number(b.gamesPlayed) || 0) - (Number(a.gamesPlayed) || 0);
    });

  const top10 = sorted.slice(0, 10).map((p, i) => {
    const score = Math.max(0, Number(p.totalScore) || 0);
    return {
      rank: i + 1,
      id: p.id,
      name: p.name || 'Player',
      avatarColor: p.avatarColor || '#f97316',
      totalScore: score,
      gamesPlayed: Math.max(0, Number(p.gamesPlayed) || 0),
      level: getLevelInfo(score).level,
      isCurrentUser: active ? p.id === active.id : false
    };
  });

  let myRank = null;
  if (active) {
    const foundIdx = sorted.findIndex(p => p.id === active.id);
    if (foundIdx !== -1) {
      myRank = foundIdx + 1;
    }
  }

  return {
    top10,
    myRank,
    totalUsers: sorted.length,
    isInTop10: myRank !== null && myRank <= 10,
    isCloud
  };
}

function getLeaderboardData() {
  try {
    const cachedRaw = localStorage.getItem(STORAGE_KEYS.CLOUD_CACHE);
    if (cachedRaw) {
      const cachedList = JSON.parse(cachedRaw);
      if (Array.isArray(cachedList) && cachedList.length > 0) {
        return formatLeaderboardEntries(cachedList, true);
      }
    }
  } catch (e) {}
  return formatLeaderboardEntries(getProfiles(), false);
}

async function fetchGlobalLeaderboardData() {
  try {
    const active = getAuthenticatedProfile();
    if (active) {
      await syncProfileToCloud(active);
    }

    const res = await fetch(`${FIREBASE_DB_URL}/leaderboard.json?t=${Date.now()}`);
    if (!res.ok) throw new Error('Firebase fetch failed');
    const rawObj = await res.json();

    const mergedMap = new Map();
    if (rawObj && typeof rawObj === 'object') {
      Object.entries(rawObj).forEach(([key, val]) => {
        if (val && typeof val === 'object') {
          const id = val.id || key;
          mergedMap.set(id, {
            id,
            name: val.name || 'Player',
            avatarColor: val.avatarColor || '#f97316',
            totalScore: Math.max(0, Number(val.totalScore) || 0),
            gamesPlayed: Math.max(0, Number(val.gamesPlayed) || 0)
          });
        }
      });
    }

    // Ensure local profiles are also reflected with up-to-date local scores
    for (const lp of getProfiles()) {
      const existing = mergedMap.get(lp.id);
      if (!existing || (lp.totalScore || 0) >= existing.totalScore) {
        mergedMap.set(lp.id, buildPublicPlayerPayload(lp));
      }
    }

    const mergedList = Array.from(mergedMap.values());
    localStorage.setItem(STORAGE_KEYS.CLOUD_CACHE, JSON.stringify(mergedList));
    return formatLeaderboardEntries(mergedList, true);
  } catch (e) {
    return getLeaderboardData();
  }
}
