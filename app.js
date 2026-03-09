/*
  Treasure Trail Data Editing Guide
  ---------------------------------
  1) Edit content in content-data.js (primary source for local runs):
     - countries[]
       - country name
       - cities[]
         - city name
         - places[] with: name, clue, lat, lng
     Optional mirror file: content.json

  Automatic behavior in this file:
  - builds quests from countries/cities/places
  - city quests: one per city (3-5 places)
  - country quests: one per country (first place from each city)
  - world quests: auto-built chunks from country signature places
  - mode detection (same city => city, same country => country, else => world)
  - random quest assignment after mode click
  - route id slug generation
  - radius defaults per mode
  - start map view generation from coordinates
*/
(function () {
  const ui = window.UI;
  const geo = window.GeoUtils;
  const el = ui.elements;
  const PROFILE_STORAGE_KEY = "treasure_trail_profile_v1";
  const XP_REWARDS = {
    correctGuess: 100,
    fastSolve: 50,
    trailComplete: 300
  };
  const FAST_SOLVE_WINDOW_MS = 20000;
  const TRAIL_MASTER_TARGET = 10;

  const state = {
    questsByMode: {
      city: [],
      country: [],
      world: []
    },
    currentQuest: null,
    currentStepIndex: 0,
    score: 0,
    wrongAttemptsCurrentStep: 0,
    totalWrongAttempts: 0,
    guessLatLng: null,
    solvedPlaces: [],
    solvedNames: [],
    startedAtMs: 0,
    clueStartedAtMs: 0,
    elapsedSeconds: 0,
    timerInterval: null,
    dataLoaded: false,
    isPlaying: false,
    profile: loadProfile()
  };

  const mapState = {
    map: null,
    guessMarker: null,
    solvedMarkers: [],
    finalMarker: null,
    routeLine: null
  };

  bootstrap();

  async function bootstrap() {
    bindEvents();
    initMap();
    ui.hideVictory();
    ui.setProgression(state.profile);

    ui.showScreen("landing");
    ui.setModeButtonsEnabled(false);
    ui.setLandingStatus("Loading quests...", "neutral");

    try {
      const contentJson = await loadGameData();
      const playableQuests = buildPlayableQuests(contentJson);

      state.questsByMode = groupQuestsByMode(playableQuests);
      state.dataLoaded = true;

      ui.setModeCounts({
        city: state.questsByMode.city.length,
        country: state.questsByMode.country.length,
        world: state.questsByMode.world.length
      });

      ui.setModeButtonsEnabled(true);
      ui.setLandingStatus("Choose a mode to begin your hunt.", "success");
    } catch (error) {
      console.error("[app] Failed to load data:", error);
      const isFileProtocol = window.location.protocol === "file:";
      const message = isFileProtocol
        ? "Could not load local content data. Make sure content-data.js is present."
        : "Could not load content-data.js/content.json. Check file structure and browser permissions.";
      ui.setLandingStatus(message, "error");
    }
  }

  async function loadGameData() {
    const bundledContent = window.TREASURE_CONTENT;
    if (bundledContent) {
      return bundledContent;
    }

    return await loadJson("content.json");
  }

  function bindEvents() {
    el.modeButtons.city.addEventListener("click", function () {
      startRandomQuestForMode("city");
    });

    el.modeButtons.country.addEventListener("click", function () {
      startRandomQuestForMode("country");
    });

    el.modeButtons.world.addEventListener("click", function () {
      startRandomQuestForMode("world");
    });

    el.submitBtn.addEventListener("click", submitGuess);
    el.resetGuessBtn.addEventListener("click", resetGuess);

    el.changeModeBtn.addEventListener("click", function () {
      endCurrentRun();
      ui.hideVictory();
      ui.showScreen("landing");
      ui.setFeedback("Select a mode to begin another quest.", "neutral");
    });

    el.playAgainBtn.addEventListener("click", function () {
      ui.hideVictory();
      endCurrentRun();
      ui.showScreen("landing");
      ui.setFeedback("Select a mode to begin another quest.", "neutral");
    });
  }

  async function loadJson(url) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        throw new Error("HTTP " + response.status + " for " + url);
      }
      return await response.json();
    } catch (fetchError) {
      return await loadJsonViaXhr(url, fetchError);
    }
  }

  function loadJsonViaXhr(url, originalError) {
    return new Promise(function (resolve, reject) {
      try {
        const xhr = new XMLHttpRequest();
        xhr.open("GET", url, true);

        xhr.onreadystatechange = function () {
          if (xhr.readyState !== 4) {
            return;
          }

          if ((xhr.status >= 200 && xhr.status < 300) || xhr.status === 0) {
            try {
              resolve(JSON.parse(xhr.responseText));
            } catch (parseError) {
              reject(parseError);
            }
            return;
          }

          reject(originalError || new Error("XHR failed for " + url));
        };

        xhr.onerror = function () {
          reject(originalError || new Error("XHR network error for " + url));
        };

        xhr.send();
      } catch (error) {
        reject(originalError || error);
      }
    });
  }

  function loadProfile() {
    const fallback = {
      xp: 0,
      trailsCompleted: 0,
      totalDiscoveries: 0,
      achievements: {}
    };

    try {
      const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
      if (!raw) {
        return fallback;
      }
      const parsed = JSON.parse(raw);
      return {
        xp: Number.isFinite(parsed.xp) ? parsed.xp : 0,
        trailsCompleted: Number.isFinite(parsed.trailsCompleted) ? parsed.trailsCompleted : 0,
        totalDiscoveries: Number.isFinite(parsed.totalDiscoveries) ? parsed.totalDiscoveries : 0,
        achievements: parsed.achievements && typeof parsed.achievements === "object" ? parsed.achievements : {}
      };
    } catch (error) {
      console.warn("[app] Could not read profile from localStorage:", error);
      return fallback;
    }
  }

  function saveProfile() {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(state.profile));
    } catch (error) {
      console.warn("[app] Could not save profile to localStorage:", error);
    }
  }

  function getLevelFromXp(xp) {
    return Math.max(1, Math.floor(Math.max(0, xp) / 500) + 1);
  }

  function awardXp(amount, popupOptions) {
    const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
    if (safeAmount <= 0) {
      return;
    }

    const prevLevel = getLevelFromXp(state.profile.xp);
    state.profile.xp += safeAmount;
    const newLevel = getLevelFromXp(state.profile.xp);

    saveProfile();
    ui.setProgression(state.profile);

    if (popupOptions) {
      ui.showRewardPopup({
        icon: popupOptions.icon || "✨",
        title: popupOptions.title || "XP Gained",
        description: "+" + safeAmount + " XP"
      });
    }

    if (newLevel > prevLevel) {
      ui.showRewardPopup({
        icon: "⭐",
        title: "Level Up",
        description: "You reached Level " + newLevel + "."
      });
    }
  }

  function unlockAchievement(key, title, description, icon) {
    if (!key) {
      return;
    }
    if (state.profile.achievements[key]) {
      return;
    }

    state.profile.achievements[key] = true;
    saveProfile();
    ui.setProgression(state.profile);

    ui.showRewardPopup({
      icon: icon || "🏅",
      title: "Achievement Unlocked: " + title,
      description: description
    });
  }

  function normalizeKey(value) {
    return String(value || "").trim().toLowerCase();
  }

  function slugify(text) {
    return String(text)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-");
  }

  function detectMode(places) {
    const cities = new Set(
      places.map(function (place) {
        return normalizeKey(place.city) + "|" + normalizeKey(place.country);
      })
    );

    const countries = new Set(
      places.map(function (place) {
        return normalizeKey(place.country);
      })
    );

    if (cities.size === 1) {
      return "city";
    }

    if (countries.size === 1) {
      return "country";
    }

    return "world";
  }

  function inferTheme(mode, places) {
    if (!places.length) {
      return "Landmarks and hidden paths";
    }

    if (mode === "city") {
      return places[0].city + " landmarks and hidden paths";
    }

    if (mode === "country") {
      return places[0].country + " landmarks and hidden paths";
    }

    return "Global landmarks and hidden paths";
  }

  function inferIntro(title, mode, places) {
    if (!places.length) {
      return "Follow a hidden trail across famous places.";
    }

    if (mode === "city") {
      return "Trace a hidden path through " + places[0].city + ".";
    }

    if (mode === "country") {
      return "Travel across " + places[0].country + " through iconic landmarks.";
    }

    return "Follow a global trail across famous places.";
  }

  function inferEnding(title) {
    return "You completed the " + title + " trail.";
  }

  const PLACE_RADIUS_METERS = 100;
  const CITY_BORDER_RADIUS_DEFAULT_METERS = 7000;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function computeCityValidationRadius(cityPlaces) {
    if (!Array.isArray(cityPlaces) || cityPlaces.length === 0) {
      return CITY_BORDER_RADIUS_DEFAULT_METERS;
    }

    if (cityPlaces.length === 1) {
      return CITY_BORDER_RADIUS_DEFAULT_METERS;
    }

    const center = cityPlaces.reduce(
      function (acc, place) {
        acc.lat += place.lat;
        acc.lng += place.lng;
        return acc;
      },
      { lat: 0, lng: 0 }
    );

    center.lat /= cityPlaces.length;
    center.lng /= cityPlaces.length;

    let maxDistance = 0;
    cityPlaces.forEach(function (place) {
      const distance = geo.haversineDistanceMeters(center.lat, center.lng, place.lat, place.lng);
      if (distance > maxDistance) {
        maxDistance = distance;
      }
    });

    return Math.round(clamp(maxDistance + 1500, 3000, 18000));
  }

  function isNonEmptyString(value) {
    return typeof value === "string" && value.trim().length > 0;
  }

  function buildQuestDrafts(contentJson) {
    if (contentJson && Array.isArray(contentJson.countries)) {
      return buildQuestDraftsFromCountries(contentJson.countries);
    }

    console.warn("[app] content.json is malformed: expected { countries: [] }");
    return [];
  }

  function buildQuestDraftsFromCountries(countries) {
    const drafts = [];
    const countrySignatures = [];

    countries.forEach(function (countryEntry, countryIndex) {
      if (!countryEntry || !isNonEmptyString(countryEntry.name) || !Array.isArray(countryEntry.cities)) {
        console.warn("[app] Invalid country entry at index", countryIndex, countryEntry);
        return;
      }

      const countryName = countryEntry.name.trim();
      const citySignatures = [];

      countryEntry.cities.forEach(function (cityEntry, cityIndex) {
        if (!cityEntry || !isNonEmptyString(cityEntry.name) || !Array.isArray(cityEntry.places)) {
          console.warn("[app] Invalid city entry in country", countryName, "at index", cityIndex, cityEntry);
          return;
        }

        const cityName = cityEntry.name.trim();
        const validPlaces = [];

        cityEntry.places.forEach(function (placeEntry, placeIndex) {
          if (
            !placeEntry ||
            !isNonEmptyString(placeEntry.name) ||
            !isNonEmptyString(placeEntry.clue) ||
            !Number.isFinite(placeEntry.lat) ||
            !Number.isFinite(placeEntry.lng)
          ) {
            console.warn(
              "[app] Invalid place entry in",
              countryName + " / " + cityName,
              "at index",
              placeIndex,
              placeEntry
            );
            return;
          }

          validPlaces.push({
            name: placeEntry.name.trim(),
            city: cityName,
            country: countryName,
            clue: placeEntry.clue.trim(),
            lat: placeEntry.lat,
            lng: placeEntry.lng
          });
        });

        if (validPlaces.length >= 3) {
          const cityPlaces = validPlaces.slice(0, 5).map(function (place) {
            return {
              name: place.name,
              city: place.city,
              country: place.country,
              clue: place.clue,
              lat: place.lat,
              lng: place.lng,
              validationType: "place",
              acceptedRadiusMeters: PLACE_RADIUS_METERS
            };
          });
          drafts.push({
            title: isNonEmptyString(cityEntry.title) ? cityEntry.title.trim() : cityName + " Secrets",
            places: cityPlaces
          });
        } else if (validPlaces.length > 0) {
          console.warn(
            "[app] City skipped for city-mode quest (needs 3-5 places):",
            countryName + " / " + cityName,
            "(got",
            validPlaces.length + ")"
          );
        }

        if (validPlaces.length > 0) {
          const cityRadius = computeCityValidationRadius(validPlaces);
          const first = validPlaces[0];

          citySignatures.push({
            name: first.name,
            city: first.city,
            country: first.country,
            clue: first.clue,
            lat: first.lat,
            lng: first.lng,
            validationType: "city",
            acceptedRadiusMeters: cityRadius
          });

          countrySignatures.push({
            name: first.name,
            city: first.city,
            country: first.country,
            clue: first.clue,
            lat: first.lat,
            lng: first.lng,
            validationType: "place",
            acceptedRadiusMeters: PLACE_RADIUS_METERS
          });
        }
      });

      if (citySignatures.length >= 3) {
        drafts.push({
          title: isNonEmptyString(countryEntry.title) ? countryEntry.title.trim() : countryName + " Grand Trail",
          places: citySignatures.slice(0, 5)
        });
      } else if (citySignatures.length > 0) {
        console.warn(
          "[app] Country skipped for country-mode quest (needs 3-5 cities with places):",
          countryName,
          "(got",
          citySignatures.length + ")"
        );
      }
    });

    let worldIndex = 1;
    const chunkSize = 4;
    for (let i = 0; i < countrySignatures.length; i += chunkSize) {
      const chunk = countrySignatures.slice(i, i + chunkSize);
      if (chunk.length < 3) {
        continue;
      }
      drafts.push({
        title: "World Mosaic " + worldIndex,
        places: chunk
      });
      worldIndex += 1;
    }

    return drafts;
  }

  function buildPlayableQuests(contentJson) {
    const playable = [];
    const usedIds = new Set();
    const questDrafts = buildQuestDrafts(contentJson);

    if (!questDrafts.length) {
      return playable;
    }

    questDrafts.forEach(function (questDraft, i) {
      if (!questDraft || typeof questDraft.title !== "string" || !Array.isArray(questDraft.places)) {
        console.warn("[app] Invalid quest object at index", i, questDraft);
        return;
      }

      if (questDraft.places.length < 3 || questDraft.places.length > 5) {
        console.warn(
          "[app] Quest ignored because place count must be 3 to 5:",
          questDraft.title,
          "(got",
          questDraft.places.length + ")"
        );
        return;
      }

      const resolvedPlaces = [];
      let hasMissingMetadata = false;

      questDraft.places.forEach(function (entry) {
        if (
          !entry ||
          typeof entry.name !== "string" ||
          typeof entry.city !== "string" ||
          typeof entry.country !== "string" ||
          typeof entry.clue !== "string" ||
          !Number.isFinite(entry.lat) ||
          !Number.isFinite(entry.lng)
        ) {
          console.warn("[app] Invalid quest place entry in", questDraft.title, entry);
          hasMissingMetadata = true;
          return;
        }

        resolvedPlaces.push({
          name: entry.name,
          city: entry.city,
          country: entry.country,
          clue: entry.clue,
          lat: entry.lat,
          lng: entry.lng,
          acceptedRadiusMeters: entry.acceptedRadiusMeters
        });
      });

      if (hasMissingMetadata || resolvedPlaces.length !== questDraft.places.length) {
        console.warn("[app] Quest skipped due to invalid or missing place metadata:", questDraft.title);
        return;
      }

      const mode = detectMode(resolvedPlaces);
      const startView = geo.calculateStartView(resolvedPlaces, mode);

      let id = slugify(questDraft.title);
      let suffix = 2;
      while (usedIds.has(id)) {
        id = slugify(questDraft.title) + "-" + suffix;
        suffix += 1;
      }
      usedIds.add(id);

      const quest = {
        id: id,
        mode: mode,
        title: questDraft.title,
        theme: inferTheme(mode, resolvedPlaces),
        introText: inferIntro(questDraft.title, mode, resolvedPlaces),
        endingText: inferEnding(questDraft.title),
        startView: startView,
        places: resolvedPlaces.map(function (place) {
          const resolvedRadius =
            Number.isFinite(place.acceptedRadiusMeters) && place.acceptedRadiusMeters > 0
              ? place.acceptedRadiusMeters
              : geo.getRadiusForMode(mode);

          return {
            name: place.name,
            city: place.city,
            country: place.country,
            clue: place.clue,
            lat: place.lat,
            lng: place.lng,
            acceptedRadiusMeters: resolvedRadius
          };
        })
      };

      playable.push(quest);
    });

    return playable;
  }

  function groupQuestsByMode(quests) {
    const grouped = {
      city: [],
      country: [],
      world: []
    };

    quests.forEach(function (quest) {
      if (!grouped[quest.mode]) {
        grouped[quest.mode] = [];
      }
      grouped[quest.mode].push(quest);
    });

    return grouped;
  }

  function startRandomQuestForMode(mode) {
    if (!state.dataLoaded) {
      ui.setLandingStatus("Data is still loading...", "neutral");
      return;
    }

    const options = state.questsByMode[mode] || [];
    if (options.length === 0) {
      ui.setLandingStatus("No valid " + mode + " quests available right now.", "error");
      return;
    }

    const quest = options[Math.floor(Math.random() * options.length)];
    startQuest(quest);
  }

  function initMap() {
    if (typeof window.L === "undefined") {
      ui.setMapWarning("Map failed to load. Check your internet connection.");
      return;
    }

    try {
      mapState.map = window.L.map("map", {
        zoomControl: true,
        minZoom: 2,
        worldCopyJump: true
      }).setView([20, 0], 2);

      const englishLabeledTiles = window.L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
        {
          attribution: "Tiles &copy; Esri",
          maxZoom: 19
        }
      );

      let fallbackApplied = false;
      englishLabeledTiles.on("tileerror", function () {
        if (fallbackApplied) {
          return;
        }
        fallbackApplied = true;

        try {
          mapState.map.removeLayer(englishLabeledTiles);
        } catch (error) {
          // ignore layer removal edge cases
        }

        const osmLabeledFallback = window.L.tileLayer(
          "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
          {
            subdomains: "abcd",
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
            maxZoom: 19
          }
        );
        osmLabeledFallback.addTo(mapState.map);

        ui.setMapWarning("English-labeled map style unavailable. Showing standard OSM labels.");
      });

      englishLabeledTiles.addTo(mapState.map);

      mapState.map.on("click", function (event) {
        if (!state.isPlaying || !state.currentQuest) {
          return;
        }

        placeGuessMarker(event.latlng.lat, event.latlng.lng);
        ui.setFeedback("Guess marker placed. Submit when ready.", "neutral");
      });

      ui.setMapWarning("");
    } catch (error) {
      console.error("[app] Map initialization failed:", error);
      ui.setMapWarning("Map initialization failed.");
    }
  }

  function startQuest(quest) {
    resetRunState();

    state.currentQuest = quest;
    state.isPlaying = true;
    state.startedAtMs = Date.now();
    state.clueStartedAtMs = Date.now();

    ui.hideVictory();
    ui.showScreen("game");
    ui.setMapActive(true);
    ui.setFeedback(quest.introText, "neutral");
    ui.updateGamePanel(state);

    if (mapState.map) {
      mapState.map.setView([quest.startView.lat, quest.startView.lng], quest.startView.zoom, {
        animate: true
      });

      setTimeout(function () {
        mapState.map.invalidateSize();
      }, 80);
    }

    startTimer();
  }

  function startTimer() {
    stopTimer();
    ui.setTimer(0);

    state.timerInterval = setInterval(function () {
      state.elapsedSeconds = Math.floor((Date.now() - state.startedAtMs) / 1000);
      ui.setTimer(state.elapsedSeconds);
    }, 1000);
  }

  function stopTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  function submitGuess() {
    if (!state.isPlaying || !state.currentQuest) {
      ui.setFeedback("Select a mode and start a quest first.", "cold");
      return;
    }

    if (!state.guessLatLng) {
      ui.setFeedback("Click a location on the map before submitting.", "cold");
      return;
    }

    const target = state.currentQuest.places[state.currentStepIndex];
    if (!target) {
      ui.setFeedback("No active clue found.", "cold");
      return;
    }

    const result = geo.validateGuess(
      { lat: state.guessLatLng.lat, lng: state.guessLatLng.lng },
      target,
      state.currentQuest.mode
    );

    if (result.isCorrect) {
      handleCorrectGuess(target, result.distanceMeters);
      return;
    }

    state.wrongAttemptsCurrentStep += 1;
    state.totalWrongAttempts += 1;
    state.score = Math.max(0, state.score - 10);

    if (result.band === "very-close") {
      ui.setFeedback("Very close. " + geo.formatDistance(result.distanceMeters) + " away.", "warm");
    } else if (result.band === "close") {
      ui.setFeedback("You are getting warmer. " + geo.formatDistance(result.distanceMeters) + " away.", "warm");
    } else {
      ui.setFeedback("This path leads elsewhere. " + geo.formatDistance(result.distanceMeters) + " away.", "cold");
    }

    ui.updateGamePanel(state);
  }

  function handleCorrectGuess(target, distanceMeters) {
    const bonus = Math.max(0, 40 - state.wrongAttemptsCurrentStep * 10);
    state.score += 100 + bonus;
    awardXp(XP_REWARDS.correctGuess, {
      icon: "✨",
      title: "Correct Location",
      description: "+" + XP_REWARDS.correctGuess + " XP"
    });

    const solveDurationMs = Date.now() - state.clueStartedAtMs;
    if (solveDurationMs <= FAST_SOLVE_WINDOW_MS) {
      awardXp(XP_REWARDS.fastSolve, {
        icon: "⚡",
        title: "Fast Solve",
        description: "+" + XP_REWARDS.fastSolve + " XP"
      });
      unlockAchievement("speed_solver", "Speed Solver", "Solved a clue in under 20 seconds.", "⚡");
    }

    state.profile.totalDiscoveries += 1;
    saveProfile();
    if (state.profile.totalDiscoveries === 1) {
      unlockAchievement("first_discovery", "First Discovery", "Found your first correct location.", "🧩");
    }

    state.solvedPlaces.push({ lat: target.lat, lng: target.lng, name: target.name });
    state.solvedNames.push(target.name);

    addSolvedMarker(target, state.currentStepIndex === state.currentQuest.places.length - 1);
    animateHintCircle(target.lat, target.lng, Math.max(120, target.acceptedRadiusMeters || 250));
    redrawRouteLine();

    if (mapState.guessMarker) {
      mapState.map.removeLayer(mapState.guessMarker);
      mapState.guessMarker = null;
    }
    state.guessLatLng = null;
    state.wrongAttemptsCurrentStep = 0;

    const justSolvedFinal = state.currentStepIndex === state.currentQuest.places.length - 1;
    if (justSolvedFinal) {
      finishQuest();
      return;
    }

    state.currentStepIndex += 1;
    state.clueStartedAtMs = Date.now();

    const revealZoom =
      state.currentQuest.mode === "city" ? 13 : state.currentQuest.mode === "country" ? 6 : 4;
    mapState.map.flyTo([target.lat, target.lng], revealZoom, { duration: 0.8 });

    ui.setFeedback(
      "Correct. Next clue unlocked. (" + geo.formatDistance(distanceMeters) + " from target)",
      "correct"
    );

    ui.updateGamePanel(state);
  }

  function finishQuest() {
    state.isPlaying = false;
    stopTimer();
    ui.setMapActive(false);

    state.elapsedSeconds = Math.floor((Date.now() - state.startedAtMs) / 1000);

    const timePenalty = Math.floor(state.elapsedSeconds / 5);
    const scoreBeforePenalty = state.score;
    const finalScore = Math.max(0, state.score - timePenalty);

    state.profile.trailsCompleted += 1;
    saveProfile();
    ui.setProgression(state.profile);

    awardXp(XP_REWARDS.trailComplete, {
      icon: "🧰",
      title: "Trail Complete",
      description: "+" + XP_REWARDS.trailComplete + " XP"
    });

    if (state.currentQuest.mode === "world") {
      unlockAchievement("world_explorer", "World Explorer", "Completed a world-mode trail.", "🌍");
    }
    if (state.profile.trailsCompleted >= TRAIL_MASTER_TARGET) {
      unlockAchievement(
        "trail_master",
        "Trail Master",
        "Completed " + TRAIL_MASTER_TARGET + " trails.",
        "👑"
      );
    }

    ui.setTimer(state.elapsedSeconds);
    ui.setFeedback("You found the final treasure.", "correct");
    ui.updateGamePanel(state);

    geo.fitMapToPoints(mapState.map, state.solvedPlaces, state.currentQuest.mode);

    ui.playTreasureCinematic({
      title: "Treasure Revealed",
      startScore: scoreBeforePenalty,
      endScore: finalScore
    }).then(function () {
      ui.showVictory({
        message: state.currentQuest.endingText,
        places: state.solvedNames,
        score: finalScore,
        timeText: ui.formatTime(state.elapsedSeconds)
      });
    });
  }

  function placeGuessMarker(lat, lng) {
    state.guessLatLng = { lat: lat, lng: lng };

    if (!mapState.map || typeof window.L === "undefined") {
      return;
    }

    if (mapState.guessMarker) {
      mapState.map.removeLayer(mapState.guessMarker);
    }

    mapState.guessMarker = window.L.marker([lat, lng], {
      icon: markerIcon("guess-marker", [18, 18])
    }).addTo(mapState.map);
  }

  function resetGuess() {
    state.guessLatLng = null;

    if (mapState.guessMarker && mapState.map) {
      mapState.map.removeLayer(mapState.guessMarker);
      mapState.guessMarker = null;
    }

    ui.setFeedback("Guess reset. Place a new marker.", "neutral");
  }

  function addSolvedMarker(target, isFinal) {
    if (!mapState.map || typeof window.L === "undefined") {
      return;
    }

    const marker = window.L.marker([target.lat, target.lng], {
      icon: markerIcon(isFinal ? "final-marker" : "solved-marker", isFinal ? [22, 22] : [18, 18])
    })
      .addTo(mapState.map)
      .bindPopup((isFinal ? "Final Treasure: " : "Found: ") + target.name);

    if (isFinal) {
      mapState.finalMarker = marker;
      marker.openPopup();
    } else {
      mapState.solvedMarkers.push(marker);
    }
  }

  function redrawRouteLine() {
    if (!mapState.map || typeof window.L === "undefined") {
      return;
    }

    if (mapState.routeLine) {
      mapState.map.removeLayer(mapState.routeLine);
      mapState.routeLine = null;
    }

    if (state.solvedPlaces.length < 2) {
      return;
    }

    mapState.routeLine = window.L.polyline(
      state.solvedPlaces.map(function (point) {
        return [point.lat, point.lng];
      }),
      {
        color: "#4F46E5",
        weight: 4,
        opacity: 0.86,
        dashArray: "10 10",
        className: "animated-route-line"
      }
    ).addTo(mapState.map);

    geo.fitMapToPoints(mapState.map, state.solvedPlaces, state.currentQuest.mode);
  }

  function animateHintCircle(lat, lng, radiusMeters) {
    if (!mapState.map || typeof window.L === "undefined" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return;
    }

    const baseRadius = Math.max(80, Math.min(4500, Number(radiusMeters) || 300));
    const circle = window.L.circle([lat, lng], {
      radius: baseRadius,
      color: "#22d3ee",
      weight: 2,
      fillColor: "#22d3ee",
      fillOpacity: 0.16
    }).addTo(mapState.map);

    const startedAt = performance.now();
    const duration = 1000;

    function step(now) {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 2);
      const radius = baseRadius + baseRadius * 0.85 * eased;
      const opacity = 0.7 * (1 - t);
      const fillOpacity = 0.18 * (1 - t);

      circle.setRadius(radius);
      circle.setStyle({
        opacity: Math.max(0, opacity),
        fillOpacity: Math.max(0, fillOpacity)
      });

      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        mapState.map.removeLayer(circle);
      }
    }

    requestAnimationFrame(step);
  }

  function markerIcon(className, size) {
    return window.L.divIcon({
      className: className,
      iconSize: size,
      iconAnchor: [Math.round(size[0] / 2), Math.round(size[1] / 2)]
    });
  }

  function clearMapObjects() {
    if (!mapState.map) {
      return;
    }

    if (mapState.guessMarker) {
      mapState.map.removeLayer(mapState.guessMarker);
      mapState.guessMarker = null;
    }

    if (mapState.routeLine) {
      mapState.map.removeLayer(mapState.routeLine);
      mapState.routeLine = null;
    }

    if (mapState.finalMarker) {
      mapState.map.removeLayer(mapState.finalMarker);
      mapState.finalMarker = null;
    }

    mapState.solvedMarkers.forEach(function (marker) {
      mapState.map.removeLayer(marker);
    });
    mapState.solvedMarkers = [];
  }

  function resetRunState() {
    stopTimer();
    clearMapObjects();

    state.currentQuest = null;
    state.currentStepIndex = 0;
    state.score = 0;
    state.wrongAttemptsCurrentStep = 0;
    state.totalWrongAttempts = 0;
    state.guessLatLng = null;
    state.solvedPlaces = [];
    state.solvedNames = [];
    state.startedAtMs = 0;
    state.elapsedSeconds = 0;
    state.clueStartedAtMs = 0;
    state.isPlaying = false;

    ui.setMapActive(false);
    ui.setTimer(0);
    ui.updateGamePanel(state);
  }

  function endCurrentRun() {
    resetRunState();
    ui.setLandingStatus("Choose a mode to begin your hunt.", "success");
  }
})();
