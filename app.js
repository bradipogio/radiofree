(function () {
  "use strict";

  var APP_VERSION = "20261223-2";

  var STORAGE_KEYS = {
    stations: "le-mie-radio:stations",
    current: "le-mie-radio:current-station",
    equalizer: "le-mie-radio:equalizer"
  };

  var RADIO_BROWSER_ENDPOINTS = [
    "https://de1.api.radio-browser.info/json/stations/search",
    "https://nl1.api.radio-browser.info/json/stations/search",
    "https://at1.api.radio-browser.info/json/stations/search"
  ];
  var RADIO_BROWSER_BASE_URLS = [
    "https://de1.api.radio-browser.info",
    "https://nl1.api.radio-browser.info",
    "https://at1.api.radio-browser.info"
  ];
  var GENRE_TAGS = [
    "00s", "60s", "70s", "80s", "90s",
    "acoustic", "adult contemporary", "alternative", "ambient", "blues",
    "chillout", "christian", "classical", "country", "dance", "disco",
    "easy listening", "electronic", "folk", "funk", "gospel", "hip hop",
    "hits", "house", "indie", "jazz", "latin", "lounge", "metal", "news",
    "oldies", "opera", "pop", "punk", "r&b", "rap", "reggae", "rock",
    "salsa", "smooth jazz", "soul", "soundtrack", "talk", "techno",
    "trance", "world"
  ];
  var SEARCH_RESULT_LIMIT = 100;
  var FILTER_SAMPLE_LIMIT = 500;
  var AUDIO_FADE_MS = 650;
  var AUDIO_TARGET_VOLUME = 1;
  var EQ_BANDS = window.RadioEQ.bands;
  var EQ_MIN_GAIN = -12;
  var EQ_MAX_GAIN = 12;

  var state = {
    stations: [],
    currentStation: null,
    editingId: null,
    storageAvailable: true,
    storageCorrupted: false,
    searchTimer: null,
    searchRequestId: 0,
    searchInFlight: false,
    filterRequestId: 0,
    pendingListen: "",
    playRequestId: 0,
    playbackStatus: "idle",
    fadeTimer: null,
    pauseIntent: "",
    interruptedWhilePlaying: false,
    resumeTimer: null,
    filtersLoaded: false,
    allCountries: [],
    allTags: [],
    eqSettings: { enabled: false, gains: [0, 0, 0, 0, 0, 0] },
    eqGraph: null,
    eqFailed: false,
    eqVerified: false,
    eqTimer: null,
    eqDeadline: null,
    eqUnavailable: !(window.AudioContext || window.webkitAudioContext)
  };

  var els = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    cacheElements();
    state.storageAvailable = storageWorks();
    state.stations = getStations();
    state.eqSettings = getEqualizerSettings();
    bindEvents();
    renderEqualizer();
    renderStations();
    restoreCurrentStation();
    updateFormMode();
    loadSearchFilters();
    registerServiceWorker();

    if (!state.storageAvailable) {
      showMessage("Il browser non permette il salvataggio locale. Puoi usare l'app, ma i dati potrebbero sparire alla chiusura.", "warning");
    } else if (state.storageCorrupted) {
      showMessage("I dati salvati nel browser non sono leggibili. Puoi importare un backup o cancellare i dati del sito dal browser.", "warning");
    }
  }

  function cacheElements() {
    els.notice = document.getElementById("notice");
    els.importChoice = document.getElementById("importChoice");
    els.stationList = document.getElementById("stationList");
    els.tabButtons = Array.prototype.slice.call(document.querySelectorAll("[data-tab]"));
    els.tabPanels = Array.prototype.slice.call(document.querySelectorAll("[data-tab-panel]"));

    els.stationForm = document.getElementById("stationForm");
    els.stationName = document.getElementById("stationName");
    els.stationStream = document.getElementById("stationStream");
    els.stationLogo = document.getElementById("stationLogo");
    els.stationNotes = document.getElementById("stationNotes");
    els.formError = document.getElementById("formError");
    els.testPlayBtn = document.getElementById("testPlayBtn");
    els.saveStationBtn = document.getElementById("saveStationBtn");
    els.clearFormBtn = document.getElementById("clearFormBtn");
    els.cancelEditBtn = document.getElementById("cancelEditBtn");
    els.deleteEditBtn = document.getElementById("deleteEditBtn");
    els.addTitle = document.getElementById("add-title");
    els.addSubtitle = document.getElementById("add-subtitle");

    els.settingsToggle = document.getElementById("settingsToggle");
    els.settingsPanel = document.getElementById("settingsPanel");
    els.settingsAddBtn = document.getElementById("settingsAddBtn");
    els.refreshAppBtn = document.getElementById("refreshAppBtn");
    els.eqEnabled = document.getElementById("eqEnabled");
    els.eqControls = document.getElementById("eqControls");
    els.eqInputs = Array.prototype.slice.call(document.querySelectorAll("[data-eq-index]"));
    els.eqResetBtn = document.getElementById("eqResetBtn");
    els.eqStatus = document.getElementById("eqStatus");

    els.searchForm = document.getElementById("searchForm");
    els.searchQuery = document.getElementById("searchQuery");
    els.filtersToggle = document.getElementById("filtersToggle");
    els.searchFilters = document.getElementById("searchFilters");
    els.searchCountry = document.getElementById("searchCountry");
    els.searchTag = document.getElementById("searchTag");
    els.searchSummary = document.getElementById("searchSummary");
    els.searchStatus = document.getElementById("searchStatus");
    els.searchResults = document.getElementById("searchResults");

    els.exportJsonBtn = document.getElementById("exportJsonBtn");
    els.importJsonBtn = document.getElementById("importJsonBtn");
    els.importFile = document.getElementById("importFile");

    els.playerBar = document.querySelector(".player-bar");
    els.playerLogo = document.getElementById("playerLogo");
    els.playerTitle = document.getElementById("playerTitle");
    els.playerStatus = document.getElementById("playerStatus");
    els.direct = document.getElementById("audioPlayer");
    var browser = window.navigator || {};
    var iOS = /iPhone|iPod|iPad/.test(browser.userAgent) ||
      (browser.platform === "MacIntel" && browser.maxTouchPoints > 1);
    els.processed = iOS && window.RadioStream && window.ReadableStream && window.OfflineAudioContext ?
      new window.RadioStream() : document.getElementById("eqPlayer");
    els.audio = els.direct;
    els.eqBadge = document.getElementById("eqBadge");
    els.eqPanel = document.getElementById("eqPanel");
    els.eqMeter = document.getElementById("eqMeter");
    els.playerError = document.getElementById("playerError");
    els.playerFavoriteButton = document.getElementById("playerFavoriteButton");
    els.playerToggleButton = document.getElementById("playerToggleButton");
    els.playerToggleIcon = document.getElementById("playerToggleIcon");
  }

  function bindEvents() {
    els.tabButtons.forEach(function (button) {
      button.addEventListener("click", function () {
        setActiveTab(button.dataset.tab);
      });
    });

    els.stationForm.addEventListener("submit", handleStationSubmit);
    els.testPlayBtn.addEventListener("click", handleTestPlay);
    els.clearFormBtn.addEventListener("click", clearFormFields);
    els.cancelEditBtn.addEventListener("click", function () {
      cancelEdit();
      setActiveTab("radio");
    });
    els.deleteEditBtn.addEventListener("click", handleDeleteFromEdit);

    els.settingsToggle.addEventListener("click", toggleSettings);
    function dismissSettings() {
      closeSettings();
      els.settingsToggle.focus();
    }
    document.getElementById("closeSettings").addEventListener("click", dismissSettings);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !els.settingsPanel.hidden) dismissSettings();
    });
    els.settingsAddBtn.addEventListener("click", openAdd);
    function openAdd() {
      if (state.editingId) cancelEdit();
      closeSettings();
      setActiveTab("add");
      els.stationName.focus();
    }

    els.searchForm.addEventListener("submit", handleSearchSubmit);
    els.searchQuery.addEventListener("input", handleSearchInput);
    els.filtersToggle.addEventListener("click", function () {
      setFiltersOpen(els.searchFilters.hidden);
    });
    els.searchQuery.addEventListener("focus", function () {
      setFiltersOpen(false);
    });
    els.searchForm.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !els.searchFilters.hidden) {
        event.preventDefault();
        setFiltersOpen(false);
        els.filtersToggle.focus();
      }
    });
    els.searchCountry.addEventListener("change", function () {
      handleFilterChange("country");
    });
    els.searchTag.addEventListener("change", function () {
      handleFilterChange("tag");
    });
    els.exportJsonBtn.addEventListener("click", function () {
      closeSettings();
      exportStationsJson();
    });
    els.importJsonBtn.addEventListener("click", function () {
      els.importFile.click();
      closeSettings();
    });
    els.importFile.addEventListener("change", handleImportFile);
    els.refreshAppBtn.addEventListener("click", refreshApp);
    els.eqEnabled.addEventListener("change", handleEqualizerToggle);
    els.eqInputs.forEach(function (input) {
      input.addEventListener("input", handleEqualizerInput);
    });
    els.eqResetBtn.addEventListener("click", resetEqualizer);

    els.playerToggleButton.addEventListener("click", handlePlayerToggle);
    els.playerFavoriteButton.addEventListener("click", function () {
      if (state.currentStation) {
        toggleFavorite(state.currentStation);
      }
    });
    bindAudio(els.direct);
    bindAudio(els.processed);
    els.eqPanel.addEventListener("toggle", refreshMeter);

    document.addEventListener("visibilitychange", handleVisibilityChange);
    document.addEventListener("click", handleDocumentClick);
    window.addEventListener("focus", handlePossibleResume);
    window.addEventListener("pageshow", handlePossibleResume);
    window.addEventListener("online", handlePossibleResume);
  }

  function bindAudio(audio) {
    // Events queued by the other player must not change the active stream.
    function onAudio(type, callback) {
      audio.addEventListener(type, function () {
        if (els.audio === audio && audio.dataset.streamUrl) callback();
      });
    }
    onAudio("play", function () {
      if (audio.paused || state.pauseIntent) return;
      state.interruptedWhilePlaying = false;
      setPlaybackStatus("loading");
    });
    onAudio("playing", function () {
      if (audio.paused || state.pauseIntent) return;
      if (audio === els.direct || state.eqVerified) commitListen();
      setPlaybackStatus("playing");
      fadeMediaVolume(AUDIO_TARGET_VOLUME, AUDIO_FADE_MS);
      updateMediaSessionPlaybackState("playing");
      if (audio === els.processed) monitorEQ();
    });
    onAudio("pause", function () {
      if (!audio.paused) return;
      stopEQCheck();
      if (state.pauseIntent === "stop") {
        state.pauseIntent = "";
        return;
      }

      if (state.currentStation && state.playbackStatus !== "idle" && state.playbackStatus !== "error") {
        if (!state.pauseIntent && (state.playbackStatus === "playing" || state.playbackStatus === "loading")) {
          state.interruptedWhilePlaying = true;
        }
        setPlaybackStatus("paused");
        updateMediaSessionPlaybackState("paused");
      }
      state.pauseIntent = "";
    });
    onAudio("waiting", function () {
      if (state.currentStation && !els.audio.paused && !state.pauseIntent) {
        setPlaybackStatus("loading");
      }
    });
    onAudio("stalled", function () {
      if (state.currentStation && !els.audio.paused && !state.pauseIntent) {
        setPlaybackStatus("loading");
      }
    });
    onAudio("canplay", function () {
      if (state.currentStation && state.playbackStatus === "loading" && els.audio.paused) {
        setPlaybackStatus("ready");
      }
    });
    onAudio("error", function () {
      if (!audio.error || state.pauseIntent) return;
      if (audio === els.processed) {
        useDirectAudio(state.playRequestId);
        return;
      }
      if (state.currentStation) {
        setPlaybackStatus("error");
        updateMediaSessionPlaybackState("none");
        showPlayerError("Non riesco a riprodurre questa radio. Lo stream potrebbe non essere compatibile con il browser.");
      }
    });
  }

  function commitListen() {
    if (state.currentStation && state.pendingListen === stationKey(state.currentStation)) {
      state.pendingListen = "";
      recordStationPlay(state.currentStation);
    }
  }

  function storageWorks() {
    try {
      var key = "le-mie-radio:storage-test";
      window.localStorage.setItem(key, "1");
      window.localStorage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  }

  function getStations() {
    if (!state.storageAvailable) {
      return [];
    }

    try {
      var raw = window.localStorage.getItem(STORAGE_KEYS.stations);
      if (!raw) {
        return [];
      }

      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        state.storageCorrupted = true;
        return [];
      }

      return parsed.reduce(function (stations, item) {
        var station = sanitizeStation(item);
        if (station) {
          stations.push(station);
        }
        return stations;
      }, []);
    } catch (error) {
      state.storageCorrupted = true;
      return [];
    }
  }

  function saveStations(stations) {
    if (!state.storageAvailable) {
      return false;
    }

    try {
      window.localStorage.setItem(STORAGE_KEYS.stations, JSON.stringify(stations));
      return true;
    } catch (error) {
      showMessage("Non riesco a salvare nel browser. Lo spazio locale potrebbe essere pieno o bloccato.", "error");
      return false;
    }
  }

  function saveCurrentStation(station) {
    if (!state.storageAvailable) {
      return;
    }

    try {
      if (!station) {
        window.localStorage.removeItem(STORAGE_KEYS.current);
      } else {
        window.localStorage.setItem(STORAGE_KEYS.current, JSON.stringify(station));
      }
    } catch (error) {
      // La radio resta comunque selezionata nella sessione corrente.
    }
  }

  function readCurrentStation() {
    if (!state.storageAvailable) {
      return null;
    }

    try {
      var raw = window.localStorage.getItem(STORAGE_KEYS.current);
      return raw ? sanitizeStation(JSON.parse(raw)) : null;
    } catch (error) {
      return null;
    }
  }

  function getEqualizerSettings() {
    var defaults = { enabled: false, gains: EQ_BANDS.map(function () { return 0; }) };
    if (!state.storageAvailable) {
      return defaults;
    }

    try {
      var raw = window.localStorage.getItem(STORAGE_KEYS.equalizer);
      if (!raw) {
        return defaults;
      }

      var parsed = JSON.parse(raw);
      var gains = Array.isArray(parsed.gains) ? parsed.gains : [];
      return {
        enabled: parsed.enabled === true,
        gains: EQ_BANDS.map(function (_, index) {
          return clampEqualizerGain(gains[index]);
        })
      };
    } catch (error) {
      return defaults;
    }
  }

  function saveEqualizerSettings() {
    if (!state.storageAvailable) {
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_KEYS.equalizer, JSON.stringify(state.eqSettings));
    } catch (error) {
      // L'equalizzatore continua a funzionare per la sessione corrente.
    }
  }

  function clampEqualizerGain(value) {
    var numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
      return 0;
    }
    return Math.max(EQ_MIN_GAIN, Math.min(EQ_MAX_GAIN, Math.round(numericValue)));
  }

  function renderEqualizer() {
    if (!els.eqEnabled || !els.eqControls) {
      return;
    }

    var enabled = state.eqSettings.enabled && !state.eqUnavailable;
    els.eqEnabled.checked = enabled;
    els.eqEnabled.disabled = state.eqUnavailable;
    els.eqControls.classList.toggle("is-disabled", !enabled);

    els.eqInputs.forEach(function (input, index) {
      var gain = clampEqualizerGain(state.eqSettings.gains[index]);
      var output = input.parentNode.querySelector("output");
      input.value = String(gain);
      input.disabled = !enabled;
      if (output) {
        output.value = (gain > 0 ? "+" : "") + gain + " dB";
      }
    });

    els.eqResetBtn.disabled = !state.eqSettings.gains.some(function (gain) {
      return clampEqualizerGain(gain) !== 0;
    });

    updateEQStatus();
  }

  function updateEQStatus() {
    var badge = "Off";
    var text = "Audio originale";
    var active = state.eqSettings.enabled && !state.eqUnavailable;
    if (state.eqUnavailable) {
      text = "Questo browser non supporta l’EQ.";
    } else if (active) {
      if (state.eqFailed) {
        badge = "Diretto";
        text = "Nessun segnale nell’EQ. Riprovo al prossimo avvio.";
        if (state.eqError === "format") text = "Formato della diretta non supportato dall’EQ.";
        if (state.eqError === "timeout") text = "Diretta interrotta. Riprovo in modalità diretta.";
        if (state.eqError === "stream") text = "Impossibile leggere l’audio della radio. Ascolto diretto.";
      } else if (els.audio === els.processed && state.playbackStatus === "playing" && state.eqVerified) {
        badge = "Attivo";
        text = "Segnale in uscita dall’EQ";
      } else if (state.playbackStatus === "loading" || state.playbackStatus === "playing") {
        badge = "Verifica";
        text = "Verifico il segnale…";
      } else {
        badge = "Pronto";
        text = "L’EQ si attiverà al prossimo ascolto.";
      }
    }
    els.eqBadge.textContent = badge;
    els.eqStatus.textContent = text;
    els.eqMeter.hidden = badge !== "Attivo";
    updatePlayerStatusText();
  }

  function handleEqualizerToggle() {
    state.eqSettings.enabled = els.eqEnabled.checked;
    state.eqFailed = false;
    saveEqualizerSettings();
    applyEqualizerGains();
    var live = state.currentStation && !state.pauseIntent &&
      (state.playbackStatus === "playing" || state.playbackStatus === "loading");
    // A verified graph can be bypassed at unity without reconnecting the radio.
    if (live && ((state.eqSettings.enabled && els.audio === els.direct) ||
        (!state.eqSettings.enabled && els.audio === els.processed && !state.eqVerified))) {
      startStream(state.eqSettings.enabled);
    }
    renderEqualizer();
    refreshMeter();
  }

  function handleEqualizerInput(event) {
    var index = Number(event.currentTarget.dataset.eqIndex);
    if (!Number.isInteger(index) || index < 0 || index >= EQ_BANDS.length) {
      return;
    }

    state.eqSettings.gains[index] = clampEqualizerGain(event.currentTarget.value);
    saveEqualizerSettings();
    applyEqualizerGains();
    renderEqualizer();
  }

  function resetEqualizer() {
    state.eqSettings.gains = EQ_BANDS.map(function () { return 0; });
    saveEqualizerSettings();
    applyEqualizerGains();
    renderEqualizer();
  }

  function applyEqualizerGains() {
    if (state.eqGraph) state.eqGraph.apply(state.eqSettings);
  }

  function prepareEQ(requestId) {
    if (!state.eqGraph) {
      var Context = window.AudioContext || window.webkitAudioContext;
      var context = new Context();
      try {
        state.eqGraph = new window.RadioEQ(context, els.processed);
      } catch (error) {
        context.close().catch(function () {});
        throw error;
      }
    }
    applyEqualizerGains();
    var ctx = state.eqGraph.context;
    // Start the context synchronously during the tap, before any network wait.
    if (window.RadioStream && els.processed instanceof window.RadioStream) {
      var unlock = ctx.createBufferSource();
      unlock.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      unlock.connect(ctx.destination);
      unlock.onended = function () { unlock.disconnect(); };
      unlock.start();
    }
    ctx.resume().catch(function () { useDirectAudio(requestId); });
  }

  function stopEQCheck() {
    window.clearTimeout(state.eqDeadline);
    window.clearInterval(state.eqTimer);
    state.eqTimer = null;
  }

  function refreshMeter() {
    if (els.audio === els.processed && state.playbackStatus === "playing" && !state.pauseIntent) {
      monitorEQ();
    }
  }

  function monitorEQ() {
    var requestId = state.playRequestId;
    var graph = state.eqGraph;
    if (!graph) return;
    window.clearInterval(state.eqTimer);
    var started = Date.now();
    function check() {
      if (requestId !== state.playRequestId || els.audio !== els.processed) return;
      var visible = !els.settingsPanel.hidden && els.eqPanel.open && !document.hidden &&
        state.eqSettings.enabled;
      if (state.eqVerified && !visible) {
        window.clearInterval(state.eqTimer);
        state.eqTimer = null;
        return;
      }
      var peak = graph.context.state === "running" ? graph.peak() : 0;
      if (!state.eqVerified && peak > 0.00001) {
        state.eqVerified = true;
        window.clearTimeout(state.eqDeadline);
        commitListen();
        updateEQStatus();
      } else if (!state.eqVerified && Date.now() - started > 5500) {
        useDirectAudio(requestId);
        return;
      }
      if (visible) {
        var fraction = Math.min(1, Math.max(0, 1 + Math.log10(peak || 1e-8) / 3));
        els.eqMeter.firstElementChild.style.transform = "scaleX(" + fraction + ")";
        els.eqMeter.classList.toggle("is-hot", peak >= 1);
      }
    }
    state.eqTimer = window.setInterval(check, 100);
  }

  function useDirectAudio(requestId) {
    if (requestId !== state.playRequestId || els.audio !== els.processed ||
        !state.currentStation || state.pauseIntent) return;
    state.eqFailed = state.eqSettings.enabled;
    state.eqError = els.processed.error && els.processed.error.message;
    startStream(false);
  }

  function addStation(station) {
    var sanitized = sanitizeStation(station);
    if (!sanitized) {
      return false;
    }

    state.stations = [sanitized].concat(state.stations);
    var persisted = saveStations(state.stations);
    renderStations();
    return persisted;
  }

  function updateStation(id, nextStation) {
    var updated = sanitizeStation(Object.assign({}, nextStation, { id: id }));
    if (!updated) {
      return false;
    }

    state.stations = state.stations.map(function (station) {
      if (station.id === id) {
        return Object.assign({}, updated, {
          createdAt: station.createdAt || updated.createdAt,
          playCount: safeNumber(station.playCount),
          lastPlayedAt: isValidDate(station.lastPlayedAt) ? station.lastPlayedAt : ""
        });
      }
      return station;
    });

    if (state.currentStation && state.currentStation.id === id) {
      state.currentStation = state.stations.find(function (station) {
        return station.id === id;
      });
      saveCurrentStation(state.currentStation);
      selectStation(state.currentStation, false);
    }

    var persisted = saveStations(state.stations);
    renderStations();
    return persisted;
  }

  function deleteStation(id) {
    var station = state.stations.find(function (item) {
      return item.id === id;
    });

    if (!station) {
      return;
    }

    state.stations = state.stations.filter(function (item) {
      return item.id !== id;
    });
    saveStations(state.stations);

    if (state.currentStation && sameStationOrUrl(state.currentStation, station)) {
      stopPlayer(true);
    }

    renderStations();
    updateFavoriteButtons();
  }

  function findDuplicateByUrl(streamUrl, ignoreId) {
    var normalized = normalizeUrl(streamUrl).toLowerCase();
    return state.stations.find(function (station) {
      return station.id !== ignoreId && normalizeUrl(station.streamUrl).toLowerCase() === normalized;
    });
  }

  function isFavorite(station) {
    return Boolean(station && findDuplicateByUrl(station.streamUrl));
  }

  function toggleFavorite(station) {
    if (!station || !station.streamUrl) {
      showMessage("Scegli prima una radio.", "warning");
      return;
    }

    var existing = findDuplicateByUrl(station.streamUrl);
    if (existing) {
      removeFavorite(existing);
      showMessage(station.name, "success", "Rimossa dai preferiti");
      return;
    }

    addFavorite(station);
  }

  function addFavorite(station) {
    var persisted = addStation({
      name: station.name,
      streamUrl: station.streamUrl,
      logoUrl: station.logoUrl,
      notes: station.country ? "Trovata su Radio Browser - " + station.country : cleanText(station.notes),
      createdAt: new Date().toISOString()
    });

    var saved = findDuplicateByUrl(station.streamUrl);
    if (saved && state.currentStation && sameStationOrUrl(state.currentStation, station)) {
      state.currentStation = Object.assign({}, saved);
      saveCurrentStation(state.currentStation);
      renderPlayer();
    }

    updateFavoriteButtons();
    showSavedRadio(station, persisted);
  }

  function removeFavorite(station) {
    state.stations = state.stations.filter(function (item) {
      return !sameStationOrUrl(item, station);
    });
    saveStations(state.stations);

    if (state.currentStation && sameStationOrUrl(state.currentStation, station)) {
      state.currentStation = Object.assign({}, state.currentStation, {
        id: "current-" + Date.now()
      });
      saveCurrentStation(state.currentStation);
      renderPlayer();
    }

    renderStations();
    updateFavoriteButtons();
    updateStationCardStates();
  }

  function sanitizeStation(input) {
    if (!input || typeof input !== "object") {
      return null;
    }

    var streamUrl = normalizeUrl(input.streamUrl || input.url || input.url_resolved);
    if (!isValidHttpUrl(streamUrl)) {
      return null;
    }

    var logoUrl = normalizeUrl(input.logoUrl || input.favicon || "");
    if (logoUrl && !isValidHttpUrl(logoUrl)) {
      logoUrl = "";
    }

    var name = cleanText(input.name);
    if (!name) {
      name = generateNameFromUrl(streamUrl);
    }

    return {
      id: cleanText(input.id) || createStationId(),
      name: name,
      streamUrl: streamUrl,
      logoUrl: logoUrl,
      notes: cleanText(input.notes),
      createdAt: isValidDate(input.createdAt) ? input.createdAt : new Date().toISOString(),
      playCount: safeNumber(input.playCount),
      lastPlayedAt: isValidDate(input.lastPlayedAt) ? input.lastPlayedAt : ""
    };
  }

  function safeNumber(value) {
    var number = Number(value);
    if (!Number.isFinite(number) || number < 0) {
      return 0;
    }
    return Math.floor(number);
  }

  function createStationId() {
    var random = Math.random().toString(36).slice(2, 8);
    return "station-" + Date.now() + "-" + random;
  }

  function cleanText(value) {
    return String(value || "").trim();
  }

  function normalizeUrl(value) {
    return String(value || "").trim();
  }

  function isValidHttpUrl(value) {
    var url = normalizeUrl(value);
    if (!/^https?:\/\//i.test(url)) {
      return false;
    }

    try {
      var parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch (error) {
      return false;
    }
  }

  function isValidDate(value) {
    return Boolean(value && !Number.isNaN(Date.parse(value)));
  }

  function dateValue(value) {
    return isValidDate(value) ? Date.parse(value) : 0;
  }

  function generateNameFromUrl(value) {
    var fallback = "Radio senza nome";
    try {
      var parsed = new URL(normalizeUrl(value));
      var parts = parsed.pathname.split("/").filter(Boolean);
      var source = parts.length ? parts[parts.length - 1] : parsed.hostname;
      source = decodeURIComponent(source);
      source = source.replace(/\.[a-z0-9]{2,5}$/i, "");
      source = source.replace(/^www\./i, "");
      source = source.replace(/[-_+.]+/g, " ");
      source = source.replace(/\s+/g, " ").trim();

      if (!source || /^(stream|listen|live|radio)$/i.test(source)) {
        source = parsed.hostname.replace(/^www\./i, "").split(".")[0];
      }

      return titleCase(source || fallback);
    } catch (error) {
      return fallback;
    }
  }

  function titleCase(value) {
    return String(value)
      .toLowerCase()
      .replace(/(^|[\s/()[\]-])([^\s/()[\]-])/g, function (match, separator, letter) {
        return separator + letter.toUpperCase();
      });
  }

  function setActiveTab(tabName) {
    closeSettings();
    document.body.classList.toggle("search-active", tabName === "search");

    els.tabPanels.forEach(function (panel) {
      panel.hidden = panel.dataset.tabPanel !== tabName;
    });

    els.tabButtons.forEach(function (button) {
      var isActive = button.dataset.tab === tabName;
      button.classList.toggle("is-active", isActive);
      if (isActive) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    });

    if (tabName !== "search") setFiltersOpen(false);

    if (tabName === "radio") {
      renderStations();
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleSettings(event) {
    event.stopPropagation();
    var willOpen = els.settingsPanel.hidden;
    els.settingsPanel.hidden = !willOpen;
    if (willOpen) refreshMeter();
    els.settingsToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
  }

  function closeSettings() {
    if (!els.settingsPanel || els.settingsPanel.hidden) {
      return;
    }

    document.getElementById("manageStations").open = false;
    els.settingsPanel.hidden = true;
    els.settingsToggle.setAttribute("aria-expanded", "false");
  }

  function handleDocumentClick(event) {
    if (!els.settingsPanel || els.settingsPanel.hidden) {
      return;
    }

    if (els.settingsToggle.contains(event.target) || els.settingsPanel.contains(event.target)) {
      return;
    }

    closeSettings();
  }

  function renderStations() {
    clearElement(els.stationList);
    var count = state.stations.length;
    var manage = document.getElementById("manageStations");
    manage.hidden = !count;
    var choices = document.getElementById("editChoices");
    clearElement(choices);
    getStationsForDisplay().forEach(function (station) {
      var choice = createElement("button", "edit-choice", station.name || "Radio senza nome");
      choice.type = "button";
      choice.addEventListener("click", function () { startEdit(station.id); });
      choices.appendChild(choice);
    });
    document.getElementById("libraryCount").textContent = count === 1 ? "1 stazione" : count + " stazioni";

    if (!state.stations.length) {
      els.stationList.appendChild(renderEmptyState());
      return;
    }

    getStationsForDisplay().forEach(function (station) {
      els.stationList.appendChild(createStationCard(station, "saved"));
    });
  }

  function getStationsForDisplay() {
    return state.stations.slice().sort(function (a, b) {
      var playDelta = safeNumber(b.playCount) - safeNumber(a.playCount);
      if (playDelta !== 0) {
        return playDelta;
      }

      var lastPlayedDelta = dateValue(b.lastPlayedAt) - dateValue(a.lastPlayedAt);
      if (lastPlayedDelta !== 0) {
        return lastPlayedDelta;
      }

      return dateValue(b.createdAt) - dateValue(a.createdAt);
    });
  }

  function renderEmptyState() {
    var card = createElement("div", "empty-card");
    var title = createElement("h2", "", "Non hai ancora preferiti");
    var text = createElement("p", "", "Cerca una stazione per nome oppure aggiungi il suo indirizzo stream.");
    var actions = createElement("div", "empty-actions");
    var searchButton = createElement("button", "button button-secondary", "Cerca radio");

    searchButton.type = "button";
    searchButton.addEventListener("click", function () {
      setActiveTab("search");
      els.searchQuery.focus();
    });

    actions.appendChild(searchButton);
    card.appendChild(title);
    card.appendChild(text);
    card.appendChild(actions);
    return card;
  }

  function createStationCard(station, source) {
    if (source === "saved") {
      return createSavedStationCard(station);
    }

    var card = createElement("article", "station-card search-result");
    var row = createElement("button", "library-row");
    var info = createElement("span", "result-info");
    var name = station.name || "Radio senza nome";
    var meta = stationMetaText(station, source);
    var warning = stationWarningText(station, source);
    row.type = "button";
    row.appendChild(createLogo(name, station.logoUrl, "station-logo"));
    info.appendChild(createElement("span", "library-name", name));
    var detail = createElement("span", "result-meta", meta);
    detail.id = "station-meta-" + els.searchResults.childElementCount;
    if (warning) {
      var mark = createElement("span", "result-warning", "⚠");
      mark.title = warning;
      mark.appendChild(createElement("span", "visually-hidden", warning));
      detail.prepend(mark);
    }
    info.appendChild(detail);
    row.setAttribute("aria-describedby", detail.id);
    row.appendChild(info);
    var action = createElement("span", "library-action");
    action.setAttribute("aria-hidden", "true");
    row.appendChild(action);
    row.addEventListener("click", function () {
      els.searchQuery.blur();
      if (card.classList.contains("is-playing")) handlePlayerToggle();
      else playStation(station, { countPlay: false });
    });
    card.appendChild(row);
    var saveButton = createFavoriteButton(station, "favorite-result-button");
    saveButton.addEventListener("click", function () {
      toggleFavorite(station);
    });
    card.appendChild(saveButton);
    setupStationCardState(card, station);
    return card;
  }

  function createSavedStationCard(station) {
    var card = createElement("article", "station-card saved-station-card");
    var row = createElement("button", "library-row");
    row.type = "button";
    row.appendChild(createLogo(station.name, station.logoUrl, "station-logo station-logo-list"));
    row.appendChild(createElement("span", "library-name", station.name || "Radio senza nome"));
    var action = createElement("span", "library-action");
    action.setAttribute("aria-hidden", "true");
    row.appendChild(action);
    row.addEventListener("click", function () {
      if (card.classList.contains("is-playing")) handlePlayerToggle();
      else playStation(station, { countPlay: true });
    });
    card.appendChild(row);
    setupStationCardState(card, station);
    return card;
  }

  function setupStationCardState(card, station) {
    card.dataset.stationKey = stationKey(station);
    updateStationCardState(card);
  }

  function setIcon(container, name) {
    var href = "#i-" + name;
    var use = container.querySelector("use");
    if (!use) {
      var ns = "http://www.w3.org/2000/svg";
      var svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("class", "ui-icon");
      svg.setAttribute("aria-hidden", "true");
      use = document.createElementNS(ns, "use");
      svg.appendChild(use);
      container.replaceChildren(svg);
    }
    if (use.getAttribute("href") !== href) use.setAttribute("href", href);
  }

  function createFavoriteButton(station, extraClassName) {
    var button = createElement("button", "button favorite-button " + (extraClassName || ""), "");
    var icon = createElement("span");
    setIcon(icon, "star");
    icon.setAttribute("aria-hidden", "true");
    button.type = "button";
    button.dataset.stationKey = stationKey(station);
    button.appendChild(icon);
    updateFavoriteButton(button, station);
    return button;
  }

  function updateFavoriteButtons() {
    Array.prototype.forEach.call(document.querySelectorAll(".favorite-button[data-station-key]"), function (button) {
      updateFavoriteButton(button, { streamUrl: button.dataset.stationKey });
    });

    updatePlayerFavoriteButton();
  }

  function updateFavoriteButton(button, station) {
    var favorite = isFavorite(station);
    var label = favorite ? "Rimuovi dai preferiti" : "Aggiungi ai preferiti";

    if (button.classList.contains("favorite-result-button")) {
      if (station.name) button.dataset.radioName = station.name;
      label += " · " + button.dataset.radioName;
    }
    button.classList.toggle("is-favorite", favorite);
    button.setAttribute("aria-label", label);
    button.title = label;
    button.setAttribute("aria-pressed", String(favorite));
  }

  function updateStationCardStates() {
    Array.prototype.forEach.call(document.querySelectorAll(".station-card[data-station-key]"), updateStationCardState);
  }

  function updateStationCardState(card) {
    var currentKey = state.currentStation ? stationKey(state.currentStation) : "";
    var isCurrent = Boolean(currentKey && card.dataset.stationKey === currentKey);
    var isPlaying = isCurrent && (state.playbackStatus === "playing" || state.playbackStatus === "loading");

    card.classList.toggle("is-current", isCurrent);
    card.classList.toggle("is-playing", isPlaying);

    if (isPlaying) {
      card.setAttribute("aria-current", "true");
    } else {
      card.removeAttribute("aria-current");
    }

    var row = card.querySelector(".library-row");
    if (row) {
      var verb = isPlaying ? "Ferma" : "Ascolta";
      row.setAttribute("aria-label", verb + " " + row.querySelector(".library-name").textContent);
      setIcon(row.querySelector(".library-action"), isPlaying ? "stop" : "play");
    }
  }

  function stationKey(station) {
    return normalizeUrl(station && station.streamUrl).toLowerCase();
  }

  function stationMetaText(station, source) {
    if (source === "search") {
      var parts = [];
      if (station.country) {
        parts.push(station.country);
      }
      if (station.codec) {
        parts.push(station.codec);
      }
      if (station.bitrate) {
        parts.push(station.bitrate + " kbps");
      }
      return parts.length ? parts.join(" · ") : "Informazioni non disponibili";
    }

    return station.streamUrl;
  }

  function stationWarningText(station, source) {
    var streamWarning = streamWarningText(station);
    if (streamWarning) {
      return streamWarning;
    }

    if (source === "search" && !station.codec && !station.bitrate) {
      return "Informazioni audio mancanti: prova Play prima di aggiungerla ai preferiti.";
    }

    return "";
  }

  function streamWarningText(station) {
    if (!station || !station.streamUrl) {
      return "";
    }

    if (isLikelyMixedContent(station.streamUrl)) {
      return "Stream HTTP: potrebbe essere bloccato quando l'app è in HTTPS.";
    }

    if (looksLikeHomepageUrl(station.streamUrl)) {
      return "Questo indirizzo sembra una homepage: potrebbe non essere lo stream diretto.";
    }

    return "";
  }

  function looksLikeHomepageUrl(value) {
    try {
      var parsed = new URL(normalizeUrl(value));
      var path = parsed.pathname.toLowerCase();

      if (/\.(html?|php|aspx?)$/i.test(path)) {
        return true;
      }

      return (!path || path === "/") && !parsed.port && !/(stream|listen|live|radio|audio)/i.test(parsed.hostname);
    } catch (error) {
      return false;
    }
  }

  function createDetails(summaryText, bodyText) {
    var details = createElement("details", "station-details");
    var summary = createElement("summary", "", summaryText);
    var code = createElement("code", "", bodyText);
    details.appendChild(summary);
    details.appendChild(code);
    return details;
  }

  function createLogo(name, logoUrl, className) {
    var logo = createElement("div", className || "station-logo");
    var fallback = createElement("span", "", initialFromName(name));
    logo.appendChild(fallback);

    if (logoUrl && isValidHttpUrl(logoUrl)) {
      var img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.src = logoUrl;
      img.addEventListener("error", function () {
        img.remove();
      });
      logo.appendChild(img);
    }

    return logo;
  }

  function initialFromName(name) {
    var text = cleanText(name);
    return text ? text.charAt(0).toUpperCase() : "R";
  }

  function formatDate(value) {
    if (!isValidDate(value)) {
      return "data non disponibile";
    }

    return new Intl.DateTimeFormat("it-IT", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric"
    }).format(new Date(value));
  }

  function handleStationSubmit(event) {
    event.preventDefault();
    hideFormError();

    var formStation = readStationForm();
    if (!formStation) {
      return;
    }

    var duplicate = findDuplicateByUrl(formStation.streamUrl, state.editingId);
    if (duplicate) {
      showFormError("Esiste già una radio nei preferiti con lo stesso URL stream.");
      return;
    }

    if (state.editingId) {
      updateStation(state.editingId, formStation);
      showMessage("Modifiche salvate.", "success");
      cancelEdit();
      setActiveTab("radio");
      return;
    }

    var persisted = addStation(formStation);
    clearFormFields();
    setActiveTab("radio");
    showSavedRadio(formStation, persisted);
  }

  function readStationForm() {
    var streamUrl = normalizeUrl(els.stationStream.value);
    var logoUrl = normalizeUrl(els.stationLogo.value);
    var name = cleanText(els.stationName.value);

    if (!streamUrl) {
      showFormError("Inserisci l'URL dello stream audio.");
      els.stationStream.focus();
      return null;
    }

    if (!isValidHttpUrl(streamUrl)) {
      showFormError("L'URL stream deve iniziare con http:// o https:// ed essere un URL valido.");
      els.stationStream.focus();
      return null;
    }

    if (logoUrl && !isValidHttpUrl(logoUrl)) {
      showFormError("L'URL logo deve iniziare con http:// o https://.");
      els.stationLogo.focus();
      return null;
    }

    return {
      id: state.editingId || createStationId(),
      name: name || generateNameFromUrl(streamUrl),
      streamUrl: streamUrl,
      logoUrl: logoUrl,
      notes: cleanText(els.stationNotes.value),
      createdAt: new Date().toISOString()
    };
  }

  function handleTestPlay() {
    hideFormError();
    var station = readStationForm();
    if (!station) {
      return;
    }

    playStation(Object.assign({}, station, { id: "test-" + Date.now() }), { countPlay: false });
    showMessage("Test avviato. Se non senti audio, lo stream potrebbe non essere diretto o compatibile.", "warning");
  }

  function clearFormFields() {
    els.stationForm.reset();
    hideFormError();
  }

  function startEdit(id) {
    var station = state.stations.find(function (item) {
      return item.id === id;
    });

    if (!station) {
      showMessage("Radio non trovata.", "error");
      return;
    }

    state.editingId = id;
    els.stationName.value = station.name;
    els.stationStream.value = station.streamUrl;
    els.stationLogo.value = station.logoUrl;
    els.stationNotes.value = station.notes;
    updateFormMode();
    setActiveTab("add");
    els.stationName.focus();
  }

  function cancelEdit() {
    state.editingId = null;
    clearFormFields();
    updateFormMode();
  }

  function updateFormMode() {
    var editing = Boolean(state.editingId);
    els.addTitle.textContent = editing ? "Modifica radio" : "Aggiungi radio";
    els.addSubtitle.textContent = editing ? "Aggiorna i dati del preferito" : "Incolla l'URL dello stream e aggiungila ai preferiti";
    els.saveStationBtn.textContent = editing ? "Salva modifiche" : "Aggiungi ai preferiti";
    els.cancelEditBtn.hidden = !editing;
    els.deleteEditBtn.hidden = !editing;
  }

  function handleDeleteFromEdit() {
    if (!state.editingId) {
      return;
    }

    var station = state.stations.find(function (item) {
      return item.id === state.editingId;
    });

    if (!station) {
      showMessage("Radio non trovata.", "error");
      return;
    }

    if (confirmDelete(station)) {
      cancelEdit();
      setActiveTab("radio");
    }
  }

  function confirmDelete(station) {
    var ok = window.confirm('Eliminare "' + station.name + '" dalla lista?');
    if (!ok) {
      return false;
    }

    deleteStation(station.id);
    showMessage("Radio eliminata.", "success");
    return true;
  }

  function setFiltersOpen(open) {
    els.searchFilters.hidden = !open;
    els.filtersToggle.setAttribute("aria-expanded", String(open));
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    var criteria = readSearchCriteria();
    if (criteria.query.length >= 2 || criteria.country || criteria.tag) {
      els.searchQuery.blur();
      setFiltersOpen(false);
      if (!els.searchSummary.hidden || state.searchInFlight) return;
    }
    window.clearTimeout(state.searchTimer);
    performSearch(criteria, true);
  }

  function handleSearchInput() {
    var criteria = readSearchCriteria();
    state.searchRequestId += 1;
    state.searchInFlight = false;
    els.filtersToggle.classList.toggle("has-filters", Boolean(criteria.country || criteria.tag));
    window.scrollTo(0, 0);
    clearSearchSummary();
    clearElement(els.searchResults);
    window.clearTimeout(state.searchTimer);

    if (!hasSearchCriteria(criteria)) {
      setSearchStatus("Cerca per nome o usa i filtri per paese e genere.");
      return;
    }

    if (criteria.query && criteria.query.length < 2 && !criteria.country && !criteria.tag) {
      setSearchStatus("Continua a scrivere per cercare.");
      return;
    }

    setSearchStatus("");
    state.searchTimer = window.setTimeout(function () {
      performSearch(criteria, false);
    }, 300);
  }

  function handleFilterChange(changedFilter) {
    var before = JSON.stringify(readSearchCriteria());
    handleSearchInput();

    updateDependentFilters(changedFilter).then(function () {
      if (JSON.stringify(readSearchCriteria()) !== before) {
        handleSearchInput();
      }
    });
  }

  async function performSearch(criteria, focusIfEmpty) {
    var requestId = state.searchRequestId + 1;
    state.searchRequestId = requestId;

    if (!hasSearchCriteria(criteria)) {
      clearSearchSummary();
      setSearchStatus("Scrivi un nome oppure scegli paese o genere.");
      if (focusIfEmpty) {
        els.searchQuery.focus();
      }
      return;
    }

    if (criteria.query && criteria.query.length < 2 && !criteria.country && !criteria.tag) {
      clearSearchSummary();
      setSearchStatus("Scrivi almeno 2 caratteri per cercare.");
      return;
    }

    clearElement(els.searchResults);
    state.searchInFlight = true;
    setSearchStatus("Cerco radio...");

    try {
      var results = await searchRadioBrowser(criteria);
      if (requestId !== state.searchRequestId) {
        return;
      }
      renderSearchResults(results, criteria);
    } catch (error) {
      if (requestId !== state.searchRequestId) {
        return;
      }
      clearElement(els.searchResults);
      clearSearchSummary();
      setSearchStatus("Non riesco a raggiungere Radio Browser. Puoi comunque aggiungere una radio manualmente.");
    } finally {
      if (requestId === state.searchRequestId) state.searchInFlight = false;
    }
  }

  function readSearchCriteria() {
    return {
      query: cleanText(els.searchQuery.value),
      country: els.searchCountry ? cleanText(els.searchCountry.value) : "",
      tag: els.searchTag ? cleanText(els.searchTag.value) : ""
    };
  }

  function hasSearchCriteria(criteria) {
    return Boolean(criteria && (criteria.query || criteria.country || criteria.tag));
  }

  async function searchRadioBrowser(criteria) {
    var searches = buildStationSearches(criteria);
    var collected = [];
    var hadSuccess = false;
    var lastError = null;

    for (var i = 0; i < searches.length; i += 1) {
      try {
        collected = collected.concat(await fetchRadioBrowserStations(searches[i]));
        hadSuccess = true;
      } catch (error) {
        lastError = error;
      }
    }

    if (!hadSuccess) {
      throw lastError || new Error("Radio Browser non raggiungibile");
    }

    return dedupeSearchResults(collected).slice(0, SEARCH_RESULT_LIMIT);
  }

  function buildStationSearches(criteria) {
    var searches = [buildStationSearchParams(criteria, criteria.query ? "name" : "")];

    if (criteria.query && !criteria.tag) {
      searches.push(buildStationSearchParams({
        query: "",
        country: criteria.country,
        tag: criteria.query
      }, "tag"));
    }

    return searches;
  }

  function buildStationSearchParams(criteria, searchMode) {
    var params = new URLSearchParams({
      limit: String(SEARCH_RESULT_LIMIT),
      hidebroken: "true",
      order: "clickcount",
      reverse: "true"
    });

    if (criteria.query && searchMode !== "tag") {
      params.set("name", criteria.query);
    }
    if (criteria.country) {
      params.set("countrycode", criteria.country);
    }
    if (criteria.tag) {
      params.set("tag", criteria.tag);
    }

    return params;
  }

  async function fetchRadioBrowserStations(params) {
    var lastError = null;
    for (var i = 0; i < RADIO_BROWSER_ENDPOINTS.length; i += 1) {
      try {
        var response = await fetchWithTimeout(RADIO_BROWSER_ENDPOINTS[i] + "?" + params.toString(), 12000);
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }

        var data = await response.json();
        if (!Array.isArray(data)) {
          throw new Error("Formato risposta non valido");
        }

        return data;
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError || new Error("Radio Browser non raggiungibile");
  }

  function dedupeSearchResults(items) {
    var seen = {};

    return items
      .map(mapRadioBrowserResult)
      .filter(Boolean)
      .filter(function (station) {
        var key = normalizeUrl(station.streamUrl).toLowerCase();
        if (!key || seen[key]) {
          return false;
        }

        seen[key] = true;
        return true;
      });
  }

  async function loadSearchFilters() {
    if (!els.searchCountry || !els.searchTag) {
      return;
    }

    populateFallbackFilters();

    try {
      var countries = await fetchRadioBrowserJson("/json/countrycodes", {
        order: "name",
        hidebroken: "true",
        limit: "300"
      });
      state.allCountries = normalizeCountries(countries);
      populateCountryFilter(state.allCountries);
    } catch (error) {
      // I filtri base restano disponibili.
    }

    try {
      var tags = await fetchRadioBrowserJson("/json/tags", {
        order: "stationcount",
        reverse: "true",
        hidebroken: "true",
        limit: "1200"
      });
      state.allTags = normalizeTags(tags).filter(isGenreTag);
      populateTagFilter(state.allTags);
    } catch (error) {
      // I filtri base restano disponibili.
    }

    state.filtersLoaded = true;
  }

  async function fetchRadioBrowserJson(path, params) {
    var query = new URLSearchParams(params || {});
    var lastError = null;

    for (var i = 0; i < RADIO_BROWSER_BASE_URLS.length; i += 1) {
      try {
        var response = await fetchWithTimeout(RADIO_BROWSER_BASE_URLS[i] + path + "?" + query.toString(), 12000);
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }

        var data = await response.json();
        if (!Array.isArray(data)) {
          throw new Error("Formato risposta non valido");
        }

        return data;
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError || new Error("Radio Browser non raggiungibile");
  }

  function populateFallbackFilters() {
    state.allCountries = normalizeCountries([
      { name: "Argentina", iso_3166_1: "AR" },
      { name: "Brazil", iso_3166_1: "BR" },
      { name: "France", iso_3166_1: "FR" },
      { name: "Germany", iso_3166_1: "DE" },
      { name: "Italy", iso_3166_1: "IT" },
      { name: "Mexico", iso_3166_1: "MX" },
      { name: "Spain", iso_3166_1: "ES" },
      { name: "United Kingdom", iso_3166_1: "GB" },
      { name: "United States", iso_3166_1: "US" }
    ]);
    state.allTags = normalizeTags(GENRE_TAGS);
    populateCountryFilter(state.allCountries);
    populateTagFilter(state.allTags);
  }

  function populateCountryFilter(countries) {
    var currentValue = els.searchCountry.value;
    resetSelect(els.searchCountry, "Tutti i paesi");

    normalizeCountries(countries).forEach(function (country) {
      var option = document.createElement("option");
      option.value = country.value;
      option.textContent = country.label;
      els.searchCountry.appendChild(option);
    });

    if (currentValue) {
      els.searchCountry.value = currentValue;
      if (els.searchCountry.value !== currentValue) {
        els.searchCountry.value = "";
      }
    }
  }

  function populateTagFilter(tags) {
    var currentValue = els.searchTag.value;
    resetSelect(els.searchTag, "Tutti i generi");

    normalizeTags(tags).forEach(function (tag) {
      var option = document.createElement("option");
      option.value = tag.value;
      option.textContent = tag.label;
      els.searchTag.appendChild(option);
    });

    if (currentValue) {
      els.searchTag.value = currentValue;
      if (els.searchTag.value !== currentValue) {
        els.searchTag.value = "";
      }
    }
  }

  async function updateDependentFilters(changedFilter) {
    var criteria = readSearchCriteria();
    var requestId = state.filterRequestId + 1;
    state.filterRequestId = requestId;

    try {
      if (changedFilter === "country") {
        if (!criteria.country) {
          populateTagFilter(state.allTags);
          return;
        }

        var countryStations = await fetchFilterStations({ country: criteria.country });
        if (requestId !== state.filterRequestId) {
          return;
        }
        populateTagFilter(extractTagsFromStations(countryStations).filter(isGenreTag));
        return;
      }

      if (changedFilter === "tag") {
        if (!criteria.tag) {
          populateCountryFilter(state.allCountries);
          return;
        }

        var tagStations = await fetchFilterStations({ tag: criteria.tag });
        if (requestId !== state.filterRequestId) {
          return;
        }
        populateCountryFilter(extractCountriesFromStations(tagStations));
      }
    } catch (error) {
      if (changedFilter === "country") {
        populateTagFilter(state.allTags);
      } else {
        populateCountryFilter(state.allCountries);
      }
    }
  }

  async function fetchFilterStations(criteria) {
    var params = buildStationSearchParams({
      query: "",
      country: criteria.country || "",
      tag: criteria.tag || ""
    }, "");
    params.set("limit", String(FILTER_SAMPLE_LIMIT));
    return fetchRadioBrowserStations(params);
  }

  function extractTagsFromStations(stations) {
    var tags = [];
    stations.forEach(function (station) {
      cleanText(station.tags).split(",").forEach(function (tag) {
        var cleaned = cleanText(tag);
        if (cleaned) {
          tags.push({ name: cleaned });
        }
      });
    });
    return normalizeTags(tags);
  }

  function extractCountriesFromStations(stations) {
    return normalizeCountries(stations.map(function (station) {
      return {
        name: station.country,
        iso_3166_1: station.countrycode
      };
    }));
  }

  function normalizeCountries(countries) {
    var seen = {};
    var displayNames = getCountryDisplayNames();

    return (countries || [])
      .map(function (country) {
        var code = cleanText(country.value || country.iso_3166_1 || country.countrycode || country.code || country.name).toUpperCase();
        var label = cleanText(country.country || country.label || (code.length === 2 && displayNames ? displayNames.of(code) : "") || country.name);

        return {
          label: label,
          value: code
        };
      })
      .filter(function (country) {
        if (!country.label || country.value.length !== 2 || seen[country.value]) {
          return false;
        }

        seen[country.value] = true;
        return true;
      })
      .sort(compareByLabel);
  }

  function normalizeTags(tags) {
    var seen = {};

    return (tags || [])
      .map(function (tag) {
        var name = cleanTagName(typeof tag === "string" ? tag : tag.value || tag.name);
        return {
          label: titleCase(cleanTagName(tag.label) || name),
          value: name
        };
      })
      .filter(function (tag) {
        var key = tag.value.toLowerCase();
        if (!tag.value || seen[key]) {
          return false;
        }

        seen[key] = true;
        return true;
      })
      .sort(compareByLabel);
  }

  function isGenreTag(tag) {
    var value = cleanText(tag.value).toLowerCase();
    if (!value) {
      return false;
    }

    return GENRE_TAGS.some(function (genre) {
      return value === genre || value.indexOf(genre + " ") !== -1 || value.indexOf(" " + genre) !== -1;
    });
  }

  function cleanTagName(value) {
    return cleanText(value)
      .replace(/^[^0-9A-Za-zÀ-ÖØ-öø-ÿ]+/, "")
      .replace(/[^0-9A-Za-zÀ-ÖØ-öø-ÿ]+$/, "")
      .replace(/\s+/g, " ");
  }

  function compareByLabel(a, b) {
    return a.label.localeCompare(b.label, "it", { sensitivity: "base" });
  }

  function getCountryDisplayNames() {
    if (!("Intl" in window) || !("DisplayNames" in Intl)) {
      return null;
    }

    try {
      return new Intl.DisplayNames(["it"], { type: "region" });
    } catch (error) {
      return null;
    }
  }

  function resetSelect(select, label) {
    clearElement(select);
    var option = document.createElement("option");
    option.value = "";
    option.textContent = label;
    select.appendChild(option);
  }

  function fetchWithTimeout(url, timeout) {
    var controller = window.AbortController ? new AbortController() : null;
    var timer = controller ? window.setTimeout(function () {
      controller.abort();
    }, timeout) : null;

    var request = fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    });

    function clearTimer() {
      if (timer) {
        window.clearTimeout(timer);
      }
    }

    return request.then(function (response) {
      clearTimer();
      return response;
    }, function (error) {
      clearTimer();
      throw error;
    });
  }

  function mapRadioBrowserResult(item) {
    var streamUrl = normalizeUrl(item.url_resolved || item.url);
    if (!isValidHttpUrl(streamUrl)) {
      return null;
    }
    var logoUrl = chooseLogoUrl(item.favicon, item.homepage);

    return {
      id: item.stationuuid ? "radio-browser-" + item.stationuuid : createStationId(),
      name: cleanText(item.name) || generateNameFromUrl(streamUrl),
      streamUrl: streamUrl,
      logoUrl: logoUrl,
      notes: "",
      createdAt: new Date().toISOString(),
      country: cleanText(item.country),
      codec: cleanText(item.codec),
      bitrate: Number(item.bitrate) > 0 ? Number(item.bitrate) : ""
    };
  }

  function chooseLogoUrl(favicon, homepage) {
    var directIcon = normalizeUrl(favicon);
    if (isValidHttpUrl(directIcon)) {
      return directIcon;
    }

    var home = normalizeUrl(homepage);
    if (!isValidHttpUrl(home)) {
      return "";
    }

    try {
      return new URL("/favicon.ico", home).href;
    } catch (error) {
      return "";
    }
  }

  function renderSearchResults(results, criteria) {
    clearElement(els.searchResults);
    if (!results.length) {
      clearSearchSummary();
      setSearchStatus("Nessun risultato valido. Prova con un nome più generico.");
      return;
    }

    setSearchStatus("");
    setSearchSummary(criteria, results.length);
    results.forEach(function (station) {
      els.searchResults.appendChild(createStationCard(station, "search"));
    });
    updateStationCardStates();
    updateFavoriteButtons();
  }

  function saveSearchResult(station) {
    toggleFavorite(station);
  }

  function setSearchStatus(message) {
    els.searchStatus.textContent = message || "";
  }

  function setSearchSummary(criteria, count) {
    if (!els.searchSummary || !criteria) {
      clearSearchSummary();
      return;
    }

    var parts = [];
    if (criteria.country) {
      parts.push(selectedOptionLabel(els.searchCountry));
    }
    if (criteria.tag) {
      parts.push(selectedOptionLabel(els.searchTag));
    }

    if (typeof count === "number") {
      parts.push(count === 1 ? "1 risultato" : count + " risultati");
    }

    if (!parts.length) {
      clearSearchSummary();
      return;
    }

    els.searchSummary.textContent = parts.join(" · ");
    els.searchSummary.hidden = false;
  }

  function clearSearchSummary() {
    if (!els.searchSummary) {
      return;
    }

    els.searchSummary.textContent = "";
    els.searchSummary.hidden = true;
  }

  function selectedOptionLabel(select) {
    if (!select || !select.selectedOptions || !select.selectedOptions.length) {
      return "";
    }

    return cleanText(select.selectedOptions[0].textContent);
  }

  function playStation(station, options) {
    var opts = options || {};
    var sanitized = sanitizeStation(station);
    if (!sanitized) {
      showMessage("Questa radio non ha un URL stream valido.", "error");
      return;
    }

    var warning = streamWarningText(sanitized);
    if (warning) {
      showMessage(warning, "warning");
    }

    var same = state.currentStation && sameStationOrUrl(state.currentStation, sanitized);
    if (same && !els.audio.paused) {
      highlightPlayer();
      return;
    }

    selectStation(sanitized, true, opts);
  }

  function recordStationPlay(station) {
    var index = state.stations.findIndex(function (item) {
      return sameStationOrUrl(item, station);
    });

    if (index === -1) {
      return station;
    }

    var updated = Object.assign({}, state.stations[index], {
      playCount: safeNumber(state.stations[index].playCount) + 1,
      lastPlayedAt: new Date().toISOString()
    });

    state.stations[index] = updated;
    saveStations(state.stations);

    if (state.currentStation && sameStationOrUrl(state.currentStation, updated)) {
      state.currentStation = updated;
      saveCurrentStation(updated);
    }

    renderStations();
    return updated;
  }

  function selectStation(station, shouldPlay, options) {
    state.currentStation = station;
    saveCurrentStation(station);
    renderPlayer();

    if (shouldPlay) {
      playCurrentStation(options);
    } else if (els.audio.dataset.streamUrl !== normalizeUrl(station.streamUrl)) {
      stopPlayer(false);
    }

    highlightPlayer();
  }

  function playCurrentStation(options) {
    var opts = options || {};
    if (!state.currentStation) {
      showMessage("Scegli prima una radio.", "warning");
      return;
    }
    state.pendingListen = opts.countPlay ? stationKey(state.currentStation) : "";
    var retryDirect = state.eqFailed && state.playbackStatus === "paused" &&
      els.direct.dataset.streamUrl === normalizeUrl(state.currentStation.streamUrl);
    state.eqFailed = retryDirect;
    startStream(state.eqSettings.enabled && !state.eqUnavailable && !retryDirect);
  }

  function unloadAudio(audio) {
    audio.dataset.streamUrl = "";
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }

  function startStream(withEQ) {
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch (error) { /* Older iOS versions use their default session. */ }
    var requestId = ++state.playRequestId;
    var streamUrl = normalizeUrl(state.currentStation.streamUrl);
    var previous = els.audio;
    var audio = withEQ ? els.processed : els.direct;
    stopEQCheck();
    state.eqVerified = false;
    state.pauseIntent = "";
    state.interruptedWhilePlaying = false;
    window.clearInterval(state.fadeTimer);
    hidePlayerError();
    els.audio = audio;
    if (previous.dataset.streamUrl && (previous !== audio || previous.dataset.streamUrl !== streamUrl)) {
      unloadAudio(previous);
    }
    if (withEQ) {
      try {
        prepareEQ(requestId);
      } catch (error) {
        useDirectAudio(requestId);
        return;
      }
      state.eqDeadline = window.setTimeout(function () {
        useDirectAudio(requestId);
      }, 15000);
    }

    if (!withEQ && state.eqGraph && state.eqGraph.context.state === "running") {
      state.eqGraph.context.suspend().catch(function () {});
    }
    if (audio.dataset.streamUrl !== streamUrl || audio.error) {
      audio.dataset.streamUrl = streamUrl;
      audio.src = streamUrl;
    }
    setMediaVolume(0);
    updateMediaSessionMetadata();
    setPlaybackStatus("loading");

    function failed(error) {
      if (requestId !== state.playRequestId) return;
      if (withEQ) {
        useDirectAudio(requestId);
        return;
      }
      setMediaVolume(AUDIO_TARGET_VOLUME);
      setPlaybackStatus("paused");
      showPlayerError(error && error.name === "NotAllowedError" ?
        "Tocca Play per avviare l’ascolto diretto." :
        "L’audio non è partito. Tocca Play per riprovare.");
    }
    try {
      var playPromise = audio.play();
      if (playPromise) playPromise.catch(failed);
    } catch (error) {
      failed(error);
    }
  }

  function handlePlayerToggle() {
    if (!state.currentStation) {
      return;
    }

    if (state.playbackStatus === "loading" || !els.audio.paused) {
      stopPlayer(false, { fade: true, intent: "stop" });
      return;
    }

    playCurrentStation({ countPlay: true });
  }

  function renderPlayer() {
    clearElement(els.playerLogo);
    hidePlayerError();

    if (!state.currentStation) {
      document.body.classList.remove("has-player");
      els.playerLogo.appendChild(createElement("span", "", "-"));
      els.playerTitle.textContent = "Nessuna radio selezionata";
      els.playerStatus.textContent = "Scegli una radio";
      els.audio.hidden = true;
      els.playerFavoriteButton.disabled = true;
      els.playerFavoriteButton.dataset.stationKey = "";
      els.playerToggleButton.disabled = true;
      setPlaybackStatus("idle");
      return;
    }

    document.body.classList.add("has-player");
    var logo = createLogo(state.currentStation.name, state.currentStation.logoUrl, "station-logo station-logo-small");
    while (logo.firstChild) {
      els.playerLogo.appendChild(logo.firstChild);
    }
    els.playerTitle.textContent = state.currentStation.name;
    els.audio.hidden = false;
    els.playerFavoriteButton.disabled = false;
    els.playerFavoriteButton.dataset.stationKey = stationKey(state.currentStation);
    updatePlayerFavoriteButton();
    els.playerToggleButton.disabled = false;
    updatePlayerButton();
  }

  function restoreCurrentStation() {
    var saved = readCurrentStation();
    if (!saved) {
      renderPlayer();
      return;
    }

    var matchingSavedStation = state.stations.find(function (station) {
      return sameStationOrUrl(station, saved);
    });

    selectStation(matchingSavedStation || saved, false);
  }

  function stopPlayer(clearCurrent, options) {
    var opts = options || {};
    state.pendingListen = "";
    state.pauseIntent = opts.intent || "stop";
    state.interruptedWhilePlaying = false;
    state.playRequestId += 1;
    stopEQCheck();
    state.eqVerified = false;
    state.eqFailed = false;
    window.clearInterval(state.fadeTimer);

    var finishStop = function () {
      if (els.audio.dataset.streamUrl) unloadAudio(els.audio);
      if (state.eqGraph && state.eqGraph.context.state === "running") {
        state.eqGraph.context.suspend().catch(function () {});
      }
      state.pauseIntent = "";
      setMediaVolume(AUDIO_TARGET_VOLUME);

      if (clearCurrent) {
        state.currentStation = null;
        saveCurrentStation(null);
        setPlaybackStatus("idle");
        updateMediaSessionPlaybackState("none");
        renderPlayer();
      } else {
        setPlaybackStatus("ready");
        updateMediaSessionPlaybackState("paused");
      }
    };

    if (opts.fade && !els.audio.paused) {
      fadeMediaVolume(0, AUDIO_FADE_MS, finishStop);
    } else {
      finishStop();
    }
  }

  function showPlayerError(message) {
    els.playerError.textContent = message;
    els.playerError.hidden = false;
  }

  function hidePlayerError() {
    els.playerError.textContent = "";
    els.playerError.hidden = true;
  }

  function setPlaybackStatus(status) {
    state.playbackStatus = status;
    updatePlayerButton();
    updateEQStatus();
    updateStationCardStates();
    updateFavoriteButtons();
  }

  function updatePlayerFavoriteButton() {
    if (!els.playerFavoriteButton) {
      return;
    }

    if (!state.currentStation) {
      updateFavoriteButton(els.playerFavoriteButton, { streamUrl: "" });
      els.playerFavoriteButton.disabled = true;
      return;
    }

    els.playerFavoriteButton.disabled = false;
    els.playerFavoriteButton.dataset.stationKey = stationKey(state.currentStation);
    updateFavoriteButton(els.playerFavoriteButton, state.currentStation);
  }

  function updatePlayerStatusText() {
    if (!els.playerStatus) {
      return;
    }

    var statusText = "Fermata";
    if (!state.currentStation || state.playbackStatus === "idle") {
      statusText = "Scegli una radio";
    } else if (state.playbackStatus === "loading") {
      statusText = "Carico...";
    } else if (state.playbackStatus === "playing") {
      statusText = "In riproduzione";
    } else if (state.playbackStatus === "error") {
      statusText = "Errore stream";
    }

    if (state.playbackStatus === "playing" && state.eqSettings.enabled) {
      if (state.eqFailed || state.eqUnavailable) statusText += " · Senza EQ";
      else if (state.eqVerified) statusText += " · EQ";
      else statusText = "Verifica EQ…";
    }
    els.playerStatus.textContent = statusText;
  }

  function setMediaVolume(value) {
    try {
      els.audio.volume = Math.max(0, Math.min(AUDIO_TARGET_VOLUME, value));
    } catch (error) {
      // iOS puo' ignorare il controllo volume via JavaScript.
    }
  }

  function fadeMediaVolume(target, duration, done) {
    window.clearInterval(state.fadeTimer);

    var start = typeof els.audio.volume === "number" ? els.audio.volume : AUDIO_TARGET_VOLUME;
    var targetVolume = Math.max(0, Math.min(AUDIO_TARGET_VOLUME, target));
    var startedAt = Date.now();

    if (duration <= 0 || Math.abs(start - targetVolume) < 0.01) {
      setMediaVolume(targetVolume);
      if (typeof done === "function") {
        done();
      }
      return;
    }

    state.fadeTimer = window.setInterval(function () {
      var progress = Math.min(1, (Date.now() - startedAt) / duration);
      var nextVolume = start + (targetVolume - start) * progress;
      setMediaVolume(nextVolume);

      if (progress >= 1) {
        window.clearInterval(state.fadeTimer);
        state.fadeTimer = null;
        setMediaVolume(targetVolume);
        if (typeof done === "function") {
          done();
        }
      }
    }, 40);
  }

  function handleVisibilityChange() {
    // Non fermiamo l'audio quando l'app va in background: serve per Maps, blocco schermo e PWA.
    if (!document.hidden) {
      handlePossibleResume();
    }
  }

  function handlePossibleResume() {
    if (els.audio === els.processed && state.eqGraph && !els.audio.paused && !state.pauseIntent) {
      var ctx = state.eqGraph.context;
      var id = state.playRequestId;
      if (ctx.state !== "running") {
        state.eqVerified = false;
        updateEQStatus();
        ctx.resume().catch(function () { useDirectAudio(id); });
        monitorEQ();
      } else {
        refreshMeter();
      }
    }
    if (!state.currentStation || !state.interruptedWhilePlaying || !els.audio.paused) {
      return;
    }

    window.clearTimeout(state.resumeTimer);
    state.resumeTimer = window.setTimeout(function () {
      if (state.interruptedWhilePlaying && state.currentStation && els.audio.paused) {
        playCurrentStation();
      }
    }, 500);
  }

  function updateMediaSessionMetadata() {
    if (!("mediaSession" in navigator) || !state.currentStation) {
      return;
    }

    try {
      if ("MediaMetadata" in window) {
        var artwork = [];
        if (state.currentStation.logoUrl) {
          artwork.push({ src: state.currentStation.logoUrl });
        }

        navigator.mediaSession.metadata = new MediaMetadata({
          title: state.currentStation.name,
          artist: "Preferiti radio",
          album: "Web radio",
          artwork: artwork
        });
      }

      navigator.mediaSession.setActionHandler("play", function () {
        playCurrentStation({ countPlay: true });
      });
      navigator.mediaSession.setActionHandler("pause", function () {
        stopPlayer(false, { fade: true, intent: "stop" });
      });
      navigator.mediaSession.setActionHandler("stop", function () {
        stopPlayer(false, { fade: true, intent: "stop" });
      });
    } catch (error) {
      // Media Session non e' disponibile ovunque.
    }
  }

  function updateMediaSessionPlaybackState(value) {
    if (!("mediaSession" in navigator)) {
      return;
    }

    try {
      navigator.mediaSession.playbackState = value;
    } catch (error) {
      // Alcuni browser espongono solo parte della Media Session API.
    }
  }

  function updatePlayerButton() {
    if (!els.playerToggleButton || !els.playerToggleIcon) {
      return;
    }

    els.playerToggleButton.classList.toggle("is-loading", state.playbackStatus === "loading");

    if (!state.currentStation) {
      setIcon(els.playerToggleIcon, "play");
      els.playerToggleButton.setAttribute("aria-label", "Play");
      return;
    }

    if (state.playbackStatus === "loading") {
      els.playerToggleIcon.replaceChildren();
      els.playerToggleButton.setAttribute("aria-label", "Stop caricamento " + state.currentStation.name);
      return;
    }

    if (!els.audio.paused && state.playbackStatus === "playing") {
      setIcon(els.playerToggleIcon, "stop");
      els.playerToggleButton.setAttribute("aria-label", "Stop " + state.currentStation.name);
      return;
    }

    setIcon(els.playerToggleIcon, "play");
    els.playerToggleButton.setAttribute("aria-label", "Play " + state.currentStation.name);
  }

  function highlightPlayer() {
    els.playerBar.classList.remove("is-highlighted");
    window.setTimeout(function () {
      els.playerBar.classList.add("is-highlighted");
    }, 20);
  }

  function sameStationOrUrl(a, b) {
    if (!a || !b) {
      return false;
    }

    return a.id === b.id || normalizeUrl(a.streamUrl).toLowerCase() === normalizeUrl(b.streamUrl).toLowerCase();
  }

  function isLikelyMixedContent(streamUrl) {
    return window.location.protocol === "https:" && /^http:\/\//i.test(streamUrl);
  }

  function exportStationsJson() {
    var payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      stations: state.stations
    };

    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "mie-radio.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    showMessage("File JSON generato. Puoi condividerlo o conservarlo sul dispositivo.", "success");
  }

  function handleImportFile(event) {
    var file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }

    var reader = new FileReader();
    reader.onload = function () {
      importStationsFromText(String(reader.result || ""));
      els.importFile.value = "";
    };
    reader.onerror = function () {
      showMessage("Non riesco a leggere il file selezionato.", "error");
      els.importFile.value = "";
    };
    reader.readAsText(file);
  }

  async function importStationsFromText(text) {
    var parsed;
    try {
      parsed = JSON.parse(cleanText(text));
    } catch (error) {
      showMessage("JSON non valido. Controlla di aver incollato tutto il contenuto del file.", "error");
      return;
    }

    var incoming = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.stations) ? parsed.stations : null;
    if (!incoming) {
      showMessage("Formato JSON non riconosciuto. Usa un array di radio o un oggetto con proprietà stations.", "error");
      return;
    }

    var mode = await askImportMode();
    if (!mode) {
      return;
    }

    var summary = mergeImportedStations(incoming, mode);
    setActiveTab("radio");
    updateFavoriteButtons();
    showImportSummary(summary);
  }

  function askImportMode() {
    var dialog = els.importChoice;
    var append = dialog.querySelector('[value="append"]');
    var replace = document.getElementById("replaceList");
    var cancel = dialog.querySelector('[value="cancel"]');
    var title = document.getElementById("choiceTitle");
    var text = document.getElementById("choiceText");
    append.hidden = false;
    replace.textContent = "Sostituisci elenco…";
    title.textContent = "Importa preferiti";
    text.textContent = "Aggiungi solo le nuove radio oppure sostituisci l’intero elenco.";
    dialog.returnValue = "";
    replace.onclick = function () {
      if (append.hidden) {
        dialog.close("replace");
        return;
      }
      append.hidden = true;
      title.textContent = "Sostituire i preferiti?";
      text.textContent = "Le radio attuali verranno rimosse e resteranno solo quelle del file.";
      replace.textContent = "Conferma sostituzione";
      cancel.focus();
    };
    return new Promise(function (resolve) {
      dialog.addEventListener("close", function () {
        var mode = dialog.returnValue;
        resolve(mode === "append" || mode === "replace" ? mode : "");
      }, { once: true });
      dialog.showModal();
    });
  }

  function mergeImportedStations(incoming, mode) {
    var summary = { imported: 0, duplicates: 0, invalid: 0, mode: mode, saved: true };
    var initialStations = mode === "replace" ? [] : state.stations;
    var knownUrls = new Set(initialStations.map(function (station) {
      return normalizeUrl(station.streamUrl).toLowerCase();
    }));
    var validStations = [];

    incoming.forEach(function (item) {
      var station = sanitizeStation(item);
      if (!station) {
        summary.invalid += 1;
        return;
      }

      var normalizedUrl = normalizeUrl(station.streamUrl).toLowerCase();
      if (knownUrls.has(normalizedUrl)) {
        summary.duplicates += 1;
        return;
      }

      knownUrls.add(normalizedUrl);
      validStations.push(station);
      summary.imported += 1;
    });

    if (validStations.length === 1) summary.name = validStations[0].name;

    if (mode === "replace") {
      if (!validStations.length) {
        return summary;
      }

      state.stations = validStations;
      summary.saved = saveStations(state.stations);
      reconcileCurrentStationAfterReplace();
      return summary;
    }

    if (validStations.length) {
      state.stations = validStations.concat(state.stations);
      summary.saved = saveStations(state.stations);
    }

    return summary;
  }

  function reconcileCurrentStationAfterReplace() {
    if (!state.currentStation) {
      return;
    }

    var matchingStation = state.stations.find(function (station) {
      return sameStationOrUrl(station, state.currentStation);
    });

    if (matchingStation) {
      state.currentStation = matchingStation;
      saveCurrentStation(matchingStation);
      selectStation(matchingStation, false);
      return;
    }

    stopPlayer(true);
  }

  function showImportSummary(summary) {
    var title = summary.mode === "replace" ? "Elenco sostituito" : "Importazione completata";
    var detail = summary.name || "";
    var type = "success";
    if (!summary.imported) {
      title = "Elenco invariato";
      detail = summary.duplicates && !summary.invalid ? "Le radio del file sono già nei preferiti." : "Nessuna nuova radio valida da importare.";
      type = "info";
    } else if (!summary.saved) {
      title = "Importazione temporanea";
      detail = "Le modifiche sono disponibili solo in questa sessione. Esporta i preferiti prima di chiudere.";
      type = "warning";
    }
    showMessage(detail, type, title, summary);
  }

  function resetLocalData() {
    var ok = window.confirm("Cancellare tutti i preferiti e l'ultima radio selezionata da questo browser?");
    if (!ok) {
      return;
    }

    state.stations = [];
    state.currentStation = null;
    state.editingId = null;
    state.eqSettings = { enabled: false, gains: EQ_BANDS.map(function () { return 0; }) };
    applyEqualizerGains();
    renderEqualizer();

    if (state.storageAvailable) {
      try {
        window.localStorage.removeItem(STORAGE_KEYS.stations);
        window.localStorage.removeItem(STORAGE_KEYS.current);
        window.localStorage.removeItem(STORAGE_KEYS.equalizer);
      } catch (error) {
        // La UI viene comunque aggiornata.
      }
    }

    stopPlayer(true);
    cancelEdit();
    clearElement(els.searchResults);
    clearSearchSummary();
    setSearchStatus("");
    renderStations();
    showMessage("Dati locali cancellati.", "success");
  }

  async function refreshApp() {
    closeSettings();


    try {
      if ("caches" in window) {
        var cacheNames = await caches.keys();
        await Promise.all(cacheNames
          .filter(function (cacheName) {
            return cacheName.indexOf("le-mie-radio-") === 0;
          })
          .map(function (cacheName) {
            return caches.delete(cacheName);
          }));
      }

      if ("serviceWorker" in navigator) {
        var registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(function (registration) {
          if (registration.waiting) {
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
          }
          return registration.update();
        }));
      }
    } catch (error) {
      // Anche se la cache non si svuota, proviamo comunque a ricaricare.
    }

    var url = new URL(window.location.href);
    url.searchParams.set("v", APP_VERSION);
    window.location.replace(url.toString());
  }

  function showFormError(message) {
    els.formError.textContent = message;
    els.formError.hidden = false;
  }

  function hideFormError() {
    els.formError.textContent = "";
    els.formError.hidden = true;
  }

  function showSavedRadio(station, persisted) {
    var text = station.name || station.streamUrl;
    if (station.country) text += " · " + station.country;
    if (!persisted) text += " — disponibile solo in questa sessione.";
    showMessage(text, persisted ? "success" : "warning", persisted ? "Aggiunta ai preferiti" : "Salvataggio temporaneo");
  }

  function showMessage(message, type, title, summary) {
    var dialog = els.notice;
    var titles = { success: "Fatto", error: "Errore", warning: "Attenzione", info: "Informazioni" };
    var icon = type === "success" ? "check" : type === "info" ? "info" : "alert";
    dialog.dataset.type = type;
    setIcon(document.getElementById("noticeIcon"), icon);
    document.getElementById("noticeTitle").textContent = title || titles[type] || titles.info;
    var text = document.getElementById("noticeText");
    text.textContent = message;
    text.hidden = !message;
    document.getElementById("importCounts").hidden = !summary;
    if (summary) {
      document.getElementById("importedCount").textContent = summary.imported;
      document.getElementById("duplicateCount").textContent = summary.duplicates;
      document.getElementById("invalidCount").textContent = summary.invalid;
    }
    if (!dialog.open) dialog.showModal();
  }

  function createElement(tagName, className, text) {
    var element = document.createElement(tagName);
    if (className) {
      element.className = className;
    }
    if (typeof text === "string") {
      element.textContent = text;
    }
    return element;
  }

  function clearElement(element) {
    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || window.location.protocol === "file:") {
      return;
    }

    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./service-worker.js")
        .then(function (registration) {
          registration.update();
        })
        .catch(function () {
          // L'app resta utilizzabile anche senza service worker.
        });
    });
  }
})();
