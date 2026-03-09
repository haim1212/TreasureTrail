(function () {
  const XP_PER_LEVEL = 500;

  function byId(id) {
    return document.getElementById(id);
  }

  const elements = {
    screens: {
      landing: byId("landing-screen"),
      game: byId("game-screen")
    },
    modeButtons: {
      city: byId("mode-city-btn"),
      country: byId("mode-country-btn"),
      world: byId("mode-world-btn")
    },
    modeCounts: {
      city: byId("mode-city-count"),
      country: byId("mode-country-count"),
      world: byId("mode-world-count")
    },
    landingStatus: byId("landing-status"),
    mapWarning: byId("map-warning"),
    mapCanvas: byId("map"),
    questTitle: byId("quest-title"),
    modeBadge: byId("mode-badge"),
    stepValue: byId("step-value"),
    scoreValue: byId("score-value"),
    timerValue: byId("timer-value"),
    xpValue: byId("xp-value"),
    levelValue: byId("level-value"),
    trailsValue: byId("trails-value"),
    trailProgressFill: byId("trail-progress-fill"),
    trailProgressText: byId("trail-progress-text"),
    xpProgressFill: byId("xp-progress-fill"),
    xpProgressText: byId("xp-progress-text"),
    clueCard: byId("clue-card"),
    clueText: byId("clue-text"),
    clueSheet: byId("clue-sheet"),
    sheetToggleBtn: byId("sheet-toggle-btn"),
    sheetToggleLabel: byId("sheet-toggle-label"),
    feedbackText: byId("feedback-text"),
    submitBtn: byId("submit-btn"),
    resetGuessBtn: byId("reset-guess-btn"),
    changeModeBtn: byId("change-mode-btn"),
    victoryModal: byId("victory-modal"),
    victoryMessage: byId("victory-message"),
    victoryTime: byId("victory-time"),
    victoryScore: byId("victory-score"),
    victoryPlaces: byId("victory-places"),
    playAgainBtn: byId("play-again-btn"),
    rewardLayer: byId("reward-layer"),
    treasureCinematic: byId("treasure-cinematic"),
    treasureChest: byId("treasure-chest"),
    treasureCinematicTitle: byId("treasure-cinematic-title"),
    treasureCinematicScore: byId("treasure-cinematic-score"),
    treasureCoins: byId("treasure-coins")
  };

  const animatedNumbers = new WeakMap();
  let clueToken = 0;
  let lastClueKey = "";
  let typewriterTimer = null;
  let audioContext = null;

  initAmbientParticles();
  initBottomSheet();

  function showScreen(screenKey) {
    Object.keys(elements.screens).forEach(function (key) {
      elements.screens[key].classList.toggle("active", key === screenKey);
    });
    document.body.classList.toggle("game-active-screen", screenKey === "game");
    if (screenKey !== "game") {
      setBottomSheetExpanded(false);
    }
  }

  function setModeButtonsEnabled(enabled) {
    Object.values(elements.modeButtons).forEach(function (button) {
      button.disabled = !enabled;
    });
  }

  function setModeCounts(counts) {
    elements.modeCounts.city.textContent = "(" + (counts.city || 0) + ")";
    elements.modeCounts.country.textContent = "(" + (counts.country || 0) + ")";
    elements.modeCounts.world.textContent = "(" + (counts.world || 0) + ")";
  }

  function setLandingStatus(message, tone) {
    elements.landingStatus.textContent = message;
    elements.landingStatus.className = "landing-status";

    if (tone === "error") {
      elements.landingStatus.classList.add("error");
    } else if (tone === "success") {
      elements.landingStatus.classList.add("success");
    }
  }

  function setMapWarning(message) {
    if (!message) {
      elements.mapWarning.classList.add("hidden");
      elements.mapWarning.textContent = "";
      return;
    }

    elements.mapWarning.textContent = message;
    elements.mapWarning.classList.remove("hidden");
  }

  function setMapActive(isActive) {
    if (!elements.mapCanvas) {
      return;
    }
    elements.mapCanvas.classList.toggle("hunt-active", Boolean(isActive));
  }

  function updateGamePanel(state) {
    const quest = state.currentQuest;
    if (!quest) {
      clueToken += 1;
      if (typewriterTimer) {
        clearInterval(typewriterTimer);
        typewriterTimer = null;
      }
      elements.questTitle.textContent = "Quest";
      elements.modeBadge.textContent = "🌍 Mode";
      elements.stepValue.textContent = "0 / 0";
      animateNumber(elements.scoreValue, 0, 250);
      elements.timerValue.textContent = "00:00";
      setTrailProgress(0);
      elements.clueText.textContent = "Select a mode to begin.";
      lastClueKey = "";
      setBottomSheetExpanded(false);
      return;
    }

    const currentPlace = quest.places[state.currentStepIndex] || null;

    elements.questTitle.textContent = quest.title;
    const modeIcons = { city: "🏙️", country: "🗺️", world: "🌍" };
    const modeIcon = modeIcons[quest.mode] || "📍";
    elements.modeBadge.textContent = modeIcon + " " + quest.mode + " mode";
    elements.stepValue.textContent =
      Math.min(state.currentStepIndex + 1, quest.places.length) + " / " + quest.places.length;
    animateNumber(elements.scoreValue, state.score, 380);

    const solvedCount = Math.min(state.currentStepIndex, quest.places.length);
    const trailPercent = quest.places.length ? Math.round((solvedCount / quest.places.length) * 100) : 0;
    setTrailProgress(trailPercent);

    if (currentPlace) {
      const clueKey = quest.id + "|" + state.currentStepIndex + "|" + currentPlace.clue;
      if (clueKey !== lastClueKey) {
        lastClueKey = clueKey;
        typewriterClue(currentPlace.clue);
      }
    }
  }

  function setTimer(seconds) {
    elements.timerValue.textContent = formatTime(seconds);
  }

  function setFeedback(message, tone) {
    elements.feedbackText.textContent = message;
    elements.feedbackText.className = "feedback";

    if (tone === "correct") {
      elements.feedbackText.classList.add("correct");
      return;
    }
    if (tone === "warm") {
      elements.feedbackText.classList.add("warm");
      return;
    }
    if (tone === "cold") {
      elements.feedbackText.classList.add("cold");
      return;
    }

    elements.feedbackText.classList.add("neutral");
  }

  function setProgression(profile) {
    const safeXP = Number.isFinite(profile.xp) ? profile.xp : 0;
    const level = Math.max(1, Math.floor(safeXP / XP_PER_LEVEL) + 1);
    const xpIntoLevel = safeXP % XP_PER_LEVEL;
    const xpPercent = Math.round((xpIntoLevel / XP_PER_LEVEL) * 100);
    const trails = Number.isFinite(profile.trailsCompleted) ? profile.trailsCompleted : 0;

    animateNumber(elements.xpValue, safeXP, 480);
    animateNumber(elements.levelValue, level, 420);
    animateNumber(elements.trailsValue, trails, 420);

    if (elements.xpProgressFill) {
      elements.xpProgressFill.style.width = xpPercent + "%";
    }
    if (elements.xpProgressText) {
      elements.xpProgressText.textContent = xpPercent + "%";
    }
  }

  function setTrailProgress(percent) {
    const safe = Math.max(0, Math.min(100, Math.round(percent)));
    if (elements.trailProgressFill) {
      elements.trailProgressFill.style.width = safe + "%";
    }
    if (elements.trailProgressText) {
      elements.trailProgressText.textContent = safe + "%";
    }
  }

  function showVictory(data) {
    elements.victoryMessage.textContent = data.message;
    elements.victoryTime.textContent = "⏱️ Total Time: " + data.timeText;
    elements.victoryScore.textContent = "🏆 Final Score: " + data.score;

    elements.victoryPlaces.innerHTML = data.places
      .map(function (place) {
        return "<li>📍 " + place + "</li>";
      })
      .join("");

    elements.victoryModal.classList.remove("hidden");
  }

  function hideVictory() {
    elements.victoryModal.classList.add("hidden");
  }

  function showRewardPopup(options) {
    if (!elements.rewardLayer) {
      return;
    }

    const opts = options || {};
    const icon = opts.icon || "🎁";
    const title = opts.title || "Reward";
    const description = opts.description || "";

    const popup = document.createElement("div");
    popup.className = "reward-popup";
    popup.innerHTML =
      '<div class="reward-icon-wrap"><span class="reward-icon">' +
      icon +
      '</span></div><p class="reward-title">' +
      escapeHtml(title) +
      "</p><p class=\"reward-description\">" +
      escapeHtml(description) +
      "</p>";

    const confetti = document.createElement("div");
    confetti.className = "reward-confetti";
    for (let i = 0; i < 14; i += 1) {
      const piece = document.createElement("span");
      piece.style.left = Math.random() * 100 + "%";
      piece.style.animationDelay = Math.random() * 220 + "ms";
      piece.style.background = i % 3 === 0 ? "#fbbf24" : i % 3 === 1 ? "#22d3ee" : "#6366f1";
      confetti.appendChild(piece);
    }
    popup.appendChild(confetti);
    elements.rewardLayer.appendChild(popup);

    setTimeout(function () {
      popup.classList.add("closing");
    }, 1800);
    setTimeout(function () {
      if (popup.parentNode) {
        popup.parentNode.removeChild(popup);
      }
    }, 2400);
  }

  function playTreasureCinematic(data) {
    if (!elements.treasureCinematic) {
      return Promise.resolve();
    }

    const opts = data || {};
    const startScore = Number.isFinite(opts.startScore) ? opts.startScore : 0;
    const endScore = Number.isFinite(opts.endScore) ? opts.endScore : startScore;
    const title = opts.title || "Treasure Unlocked";

    if (elements.treasureCinematicTitle) {
      elements.treasureCinematicTitle.textContent = title;
    }
    if (elements.treasureCinematicScore) {
      elements.treasureCinematicScore.textContent = String(startScore);
    }

    elements.treasureCinematic.classList.remove("hidden");
    elements.treasureCinematic.classList.remove("cinematic-active");
    void elements.treasureCinematic.offsetWidth;
    elements.treasureCinematic.classList.add("cinematic-active");

    if (elements.treasureChest) {
      elements.treasureChest.classList.remove("open");
    }

    populateCoins();
    setTimeout(function () {
      if (elements.treasureChest) {
        elements.treasureChest.classList.add("open");
      }
    }, 320);

    animateValue(startScore, endScore, 1700, function (value) {
      if (elements.treasureCinematicScore) {
        elements.treasureCinematicScore.textContent = "🏆 " + String(Math.round(value));
      }
    });

    return new Promise(function (resolve) {
      setTimeout(function () {
        elements.treasureCinematic.classList.add("hidden");
        resolve();
      }, 2800);
    });
  }

  function formatTime(totalSeconds) {
    const safe = Math.max(0, Math.floor(totalSeconds));
    const minutes = String(Math.floor(safe / 60)).padStart(2, "0");
    const seconds = String(safe % 60).padStart(2, "0");
    return minutes + ":" + seconds;
  }

  function typewriterClue(text) {
    clueToken += 1;
    const token = clueToken;
    if (typewriterTimer) {
      clearInterval(typewriterTimer);
      typewriterTimer = null;
    }

    if (!elements.clueText) {
      return;
    }

    if (elements.clueCard) {
      elements.clueCard.classList.remove("clue-reveal");
      void elements.clueCard.offsetWidth;
      elements.clueCard.classList.add("clue-reveal");
    }

    playClueSound();
    elements.clueText.textContent = "";
    let index = 0;

    typewriterTimer = setInterval(function () {
      if (token !== clueToken) {
        clearInterval(typewriterTimer);
        typewriterTimer = null;
        return;
      }

      index += 1;
      elements.clueText.textContent = text.slice(0, index);

      if (index >= text.length) {
        clearInterval(typewriterTimer);
        typewriterTimer = null;
      }
    }, 16);
  }

  function playClueSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      if (!audioContext) {
        audioContext = new AudioCtx();
      }
      if (audioContext.state === "suspended") {
        audioContext.resume();
      }

      const now = audioContext.currentTime;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(680, now);
      oscillator.frequency.exponentialRampToValueAtTime(420, now + 0.08);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.11);
    } catch (error) {
      // Audio can fail on strict browser policies; gameplay should continue.
    }
  }

  function animateNumber(element, target, duration) {
    if (!element) {
      return;
    }
    const to = Number.isFinite(target) ? target : 0;
    const current = animatedNumbers.get(element);
    const from = current && Number.isFinite(current.value) ? current.value : parseFloat(element.textContent) || 0;

    if (Math.abs(to - from) < 0.5) {
      element.textContent = String(Math.round(to));
      animatedNumbers.set(element, { value: to });
      return;
    }

    animateValue(from, to, duration || 350, function (value) {
      element.textContent = String(Math.round(value));
      animatedNumbers.set(element, { value: value });
    });
  }

  function animateValue(from, to, duration, onUpdate) {
    const start = performance.now();
    const total = Math.max(80, duration || 300);

    function frame(now) {
      const t = Math.min(1, (now - start) / total);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = from + (to - from) * eased;
      onUpdate(value);
      if (t < 1) {
        requestAnimationFrame(frame);
      }
    }

    requestAnimationFrame(frame);
  }

  function initAmbientParticles() {
    const existing = byId("ambient-particles");
    if (existing) {
      return;
    }

    const layer = document.createElement("div");
    layer.id = "ambient-particles";
    layer.className = "ambient-particles";

    for (let i = 0; i < 24; i += 1) {
      const particle = document.createElement("span");
      particle.style.left = Math.random() * 100 + "%";
      particle.style.animationDelay = Math.random() * 7 + "s";
      particle.style.animationDuration = 7 + Math.random() * 8 + "s";
      particle.style.opacity = (0.16 + Math.random() * 0.5).toFixed(2);
      particle.style.transform = "scale(" + (0.6 + Math.random() * 1.2).toFixed(2) + ")";
      layer.appendChild(particle);
    }

    document.body.appendChild(layer);
  }

  function initBottomSheet() {
    if (!elements.clueSheet || !elements.sheetToggleBtn) {
      return;
    }

    setBottomSheetExpanded(false);
    elements.sheetToggleBtn.addEventListener("click", function () {
      const shouldExpand = !elements.clueSheet.classList.contains("sheet-expanded");
      setBottomSheetExpanded(shouldExpand);
    });
  }

  function setBottomSheetExpanded(expanded) {
    if (!elements.clueSheet) {
      return;
    }

    elements.clueSheet.classList.toggle("sheet-expanded", Boolean(expanded));
    elements.clueSheet.classList.toggle("sheet-collapsed", !expanded);
    document.body.classList.toggle("sheet-expanded", Boolean(expanded));

    if (elements.sheetToggleBtn) {
      elements.sheetToggleBtn.setAttribute("aria-expanded", expanded ? "true" : "false");
    }

    if (elements.sheetToggleLabel) {
      elements.sheetToggleLabel.textContent = expanded ? "Less" : "More";
    }
  }

  function populateCoins() {
    if (!elements.treasureCoins) {
      return;
    }

    elements.treasureCoins.innerHTML = "";
    for (let i = 0; i < 18; i += 1) {
      const coin = document.createElement("span");
      coin.textContent = "🪙";
      coin.style.left = 10 + Math.random() * 80 + "%";
      coin.style.animationDelay = i * 50 + "ms";
      coin.style.setProperty("--coin-x", (Math.random() * 120 - 60).toFixed(0) + "px");
      coin.style.transform = "translateY(0) scale(" + (0.8 + Math.random() * 0.6).toFixed(2) + ")";
      elements.treasureCoins.appendChild(coin);
    }
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  window.UI = {
    elements: elements,
    showScreen: showScreen,
    setModeButtonsEnabled: setModeButtonsEnabled,
    setModeCounts: setModeCounts,
    setLandingStatus: setLandingStatus,
    setMapWarning: setMapWarning,
    setMapActive: setMapActive,
    updateGamePanel: updateGamePanel,
    setTimer: setTimer,
    setFeedback: setFeedback,
    setProgression: setProgression,
    setTrailProgress: setTrailProgress,
    showRewardPopup: showRewardPopup,
    playTreasureCinematic: playTreasureCinematic,
    showVictory: showVictory,
    hideVictory: hideVictory,
    formatTime: formatTime
  };
})();
