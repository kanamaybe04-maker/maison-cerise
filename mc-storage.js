'use strict';

const mcStorage = (() => {
  const format = 'maison-cerise-backup';
  const databaseName = `maison-cerise:${new URL('./', location.href).pathname}`;
  const storeName = 'local-data';
  const recordKey = 'records';
  const withoutData = () => ({
    state: null,
    stateRevision: 0,
    session: emptySession(),
    revision: 0,
    currentDraw: null,
    draws: {},
    generation: 0,
  });
  let connection;

  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const natural = value => Number.isSafeInteger(value) && value >= 0;
  const time = value => natural(value) && value <= 8.64e15;
  const validKeys = value => object(value) && Object.keys(value).every(key => !['__proto__', 'prototype', 'constructor'].includes(key));
  const dictionary = (value, validate) => validKeys(value) && Object.values(value).every(validate);
  const recordState = value => value === null || (validKeys(value) &&
    dictionary(value.notes, note => typeof note === 'string' || (validKeys(note) && typeof note.text === 'string' && (note.editedAt === undefined || time(note.editedAt)))) &&
    dictionary(value.done, validKeys) && dictionary(value.drafts, validKeys) && dictionary(value.review, validKeys) &&
    typeof value.active === 'string' && time(value.updatedAt));
  const cardIds = new Set(mcContent.content.cards.map(card => card.id));
  const spreadIds = new Set(['single', ...mcContent.content.spreads.map(spread => spread.id)]);
  const lessonIds = new Set(Object.keys(mcContent.lessons));
  const isChoice = value => value === null || (natural(value) && value <= 2);
  const validProgress = session => validKeys(session) &&
    Array.isArray(session.completed) && session.completed.every(id => lessonIds.has(id)) &&
    (session.active === null || (validKeys(session.active) && session.active.id === firstOpen(session.completed) &&
      natural(session.active.page) && session.active.page <= 5 && natural(session.active.skill) && session.active.skill <= skills.length &&
      natural(session.active.attempt) && isChoice(session.active.choice) && typeof session.active.submitted === 'boolean' &&
      (session.active.round === undefined || natural(session.active.round)) &&
      Array.isArray(session.active.passed) && session.active.passed.every(skill => skills.includes(skill)))) &&
    dictionary(session.history, entry => validKeys(entry) && lessonIds.has(entry.id) && isChoice(entry.choice) && typeof entry.ok === 'boolean' && time(entry.at)) &&
    dictionary(session.reviews, entry => validKeys(entry) && time(entry.completedAt) && natural(entry.round) && time(entry.due) && Array.isArray(entry.weak) && entry.weak.every(skill => skills.includes(skill))) &&
    (session.review === null || (validKeys(session.review) && lessonIds.has(session.review.id) && typeof session.review.submitted === 'boolean' && isChoice(session.review.choice) &&
      mcContent.lessons[session.review.id]?.questions[session.review.skill]?.some(question => question.id === session.review.qid)));
  const validDraw = draw => validKeys(draw) && ['setup', 'washing', 'pick', 'reveal'].includes(draw.phase) &&
    ['preset', 'free'].includes(draw.mode) && spreadIds.has(draw.spread) &&
    ['freeCount', 'freeGuide', 'question', 'number', 'notes'].every(key => typeof draw[key] === 'string') &&
    typeof draw.reversals === 'boolean' && typeof draw.preview === 'boolean' &&
    (draw.savedId === undefined || (typeof draw.savedId === 'string' && /^[\w-]+$/.test(draw.savedId))) &&
    (draw.savedAt === undefined || time(draw.savedAt)) &&
    Array.isArray(draw.deck) && draw.deck.length <= 78 &&
    draw.deck.every(card => validKeys(card) && cardIds.has(card.id) && typeof card.rev === 'boolean') &&
    Array.isArray(draw.picks) && draw.picks.every(index => natural(index) && index < draw.deck.length) &&
    (draw.phase !== 'reveal' || draw.picks.length > 0);
  const validHistory = draw => validDraw(draw) && draw.phase === 'reveal' &&
    typeof draw.savedId === 'string' && time(draw.savedAt);

  function unwrap(envelope) {
    if (envelope?.format === format && envelope.version === 1 && validKeys(envelope.data)) {
      const { state, session, revision, currentDraw, draws } = envelope.data;
      if (recordState(state) && validProgress(session) && natural(revision) &&
          (currentDraw === null || validDraw(currentDraw)) && dictionary(draws, validHistory)) {
        return { ...withoutData(), state, session, revision, currentDraw, draws };
      }
    }
    if (validKeys(envelope) && validKeys(envelope.kv) && validProgress(envelope.session) && natural(envelope.revision)) {
      const legacyState = envelope.kv['tarot-workbook-v1'];
      const cached = typeof legacyState === 'string' ? JSON.parse(legacyState) : null;
      const entries = [envelope.state ?? null, cached];
      if (entries.every(recordState)) {
        const state = entries.sort((a, b) => (b?.updatedAt ?? -1) - (a?.updatedAt ?? -1))[0];
        return { ...withoutData(), state, session: envelope.session, revision: envelope.revision };
      }
    }
    throw new Error('这不是可读取的 Maison Cerise 备份。');
  }

  function open() {
    connection ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
    return connection;
  }

  async function transaction(update) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, update ? 'readwrite' : 'readonly');
      const store = tx.objectStore(storeName);
      const request = store.get(recordKey);
      let result, failure;
      request.onsuccess = () => {
        try {
          result = update ? update(request.result) : request.result;
          if (update) store.put(result, recordKey);
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('本机存储交易已中断。'));
    });
  }

  const read = () => transaction();

  function initialize() {
    return transaction(data => {
      if (data) return data;
      let legacy;
      try { legacy = localStorage.getItem('maison-cerise-offline-v1'); } catch (_) {}
      return legacy ? unwrap(JSON.parse(legacy)) : withoutData();
    });
  }

  function change(generation, update) {
    return transaction(data => {
      if (generation !== data.generation) throw new Error('本机记录已在另一个窗口恢复，请关闭此窗口后重新打开。');
      update(data);
      return data;
    });
  }

  async function backup() {
    const { state, session, revision, currentDraw, draws } = await read();
    return JSON.stringify({ format, version: 1, data: { state, session, revision, currentDraw, draws } }, null, 2);
  }

  async function restore(replacement) {
    return transaction(current => ({ ...replacement, generation: current.generation + 1 }));
  }

  return { initialize, read, change, backup, unwrap, restore, recordState, validDraw };
})();
