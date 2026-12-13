/* Simulator UI and a generic engine.
   The engine only adds up the numbers in the model. The model comes from the Excel
   tables (see model-loader.js), or from the demo model in model-config.js while the
   tables are not filled in yet. Requires site.js, model-config.js, and model-loader.js. */

(function () {
  var state = {};
  var off = {};        /* decisions the user has turned off: { d3: true } */
  var MIN_ON = 2;      /* at least this many decisions must stay on */
  var prev = null;
  var CIRC = 2 * Math.PI * 40;

  function optionOf(d, id) { return d.options.filter(function (o) { return o.id === id; })[0]; }
  function indicator(id) { return MODEL.indicators.filter(function (i) { return i.id === id; })[0]; }
  function signed(n) { return (n > 0 ? "+" : "−") + Math.abs(n); }

  function reset() {
    MODEL.decisions.forEach(function (d) { state[d.id] = d.options[0].id; });
    off = {};
    prev = null;
  }

  /* Formats an effects map as a list with one colored line per indicator:
     "Consequence A +10", "Consequence B -5", ... */
  function effectText(effects) {
    return '<ul class="effect-list">' + Object.keys(effects).filter(function (k) { return effects[k]; }).map(function (k) {
      return "<li>" + esc(indicator(k).label) + ' <span class="' + (effects[k] > 0 ? "pos" : "neg") + '">' + signed(effects[k]) + "</span></li>";
    }).join("") + "</ul>";
  }

  /* Puts "Gains:" and "Loses:" in separate paragraphs, with the labels in bold. */
  function whoText(text) {
    var parts = esc(text || "Not described yet.").split(/\s*(?=Loses:)/);
    return parts.map(function (p) {
      return '<div class="seg">' + p.trim().replace(/^(Gains:|Loses:)/, "<strong>$1</strong>") + "</div>";
    }).join("");
  }

  /* Pure function: state in, scores and explanation rows out. */
  function calculate() {
    var scores = {}, why = [], who = [];
    MODEL.indicators.forEach(function (i) { scores[i.id] = MODEL.baseline; });

    MODEL.decisions.forEach(function (d) {
      if (off[d.id]) {
        why.push({ cause: esc(d.label) + ' ➜ <span class="off-note">Turned off</span>', result: '<span class="off-note">Not included in the scores.</span>' });
        return;
      }
      var o = optionOf(d, state[d.id]);
      Object.keys(o.effects).forEach(function (k) { scores[k] += o.effects[k]; });
      why.push({ cause: esc(d.label) + " ➜ " + esc(o.label), result: effectText(o.effects) });
      who.push({ decision: esc(d.label), text: whoText(o.who) });
    });

    var fired = [];
    MODEL.interactions.forEach(function (ix, n) {
      /* An interaction needs both of its decisions to be on. */
      var on = ix.when.every(function (c) { return !off[c[0]] && state[c[0]] === c[1]; });
      if (!on) { return; }
      Object.keys(ix.effects).forEach(function (k) { scores[k] += ix.effects[k]; });
      var combo = ix.when.map(function (c) {
        var d = MODEL.decisions.filter(function (x) { return x.id === c[0]; })[0];
        return esc(optionOf(d, c[1]).label);
      }).join(" + ");
      fired.push({
        cause: "Interaction " + (n + 1) + ": " + combo,
        result: effectText(ix.effects) + '<p class="ix-why">' + esc(ix.why) + "</p>"
      });
    });
    why = [{ section: "Rules" }].concat(why);
    if (fired.length) { why = why.concat([{ section: "Interactions" }], fired); }

    Object.keys(scores).forEach(function (k) { scores[k] = Math.max(0, Math.min(100, scores[k])); });

    var ranked = MODEL.indicators.slice().sort(function (a, b) { return scores[b.id] - scores[a.id]; });
    var hi = ranked[0], lo = ranked[ranked.length - 1];
    var trade = [
      { measure: "Strongest indicator", result: "<strong>" + esc(hi.label) + "</strong> (" + scores[hi.id] + ")" },
      { measure: "Weakest indicator", result: "<strong>" + esc(lo.label) + "</strong> (" + scores[lo.id] + ")" },
      { measure: "What is traded off", result: "Gains in " + esc(hi.label) + " come at the expense of " + esc(lo.label) + " under this set of decisions." }
    ];
    return { scores: scores, why: why, who: who, trade: trade };
  }

  function table(head, rows, keys) {
    return '<div class="table-wrap"><table><thead><tr>' + head.map(function (h) { return "<th>" + h + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) {
        if (r.section) { return '<tr class="sub-row"><td colspan="' + keys.length + '">' + r.section + "</td></tr>"; }
        return "<tr>" + keys.map(function (k) { return "<td>" + r[k] + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>";
  }

  function buildDecisions() {
    document.getElementById("decisions").innerHTML = MODEL.decisions.map(function (d) {
      var opts = d.options.map(function (o) {
        var id = d.id + "-" + o.id;
        return '<div class="opt"><input type="radio" name="' + d.id + '" id="' + id + '" value="' + o.id + '"' +
          (state[d.id] === o.id ? " checked" : "") + '><label for="' + id + '"><div><b>' + esc(o.label) +
          "</b><span>" + esc(o.blurb) + "</span></div></label></div>";
      }).join("");
      return '<fieldset class="decision" data-decision="' + d.id + '"><legend><span>' + esc(d.label) + "</span>" +
        '<label class="dec-switch"><input type="checkbox" data-toggle="' + d.id + '" checked>' +
        '<span class="dec-switch-track" aria-hidden="true"></span><span class="dec-switch-text">On</span></label></legend>' + (d.hint ? '<p class="hint">' + esc(d.hint) + "</p>" : "") +
        '<div class="options">' + opts + "</div></fieldset>";
    }).join("");
  }

  function buildGauges() {
    document.getElementById("gauges").innerHTML = MODEL.indicators.map(function (i) {
      var cat = MODEL.categories[i.category];
      return '<div class="gauge"><svg viewBox="0 0 100 100" role="img" aria-label="' + esc(i.label) + ' score">' +
        '<circle class="ring-bg" cx="50" cy="50" r="40" fill="none" stroke-width="9"/>' +
        '<circle class="ring-fg" id="r-' + i.id + '" cx="50" cy="50" r="40" fill="none" stroke-width="9" stroke-linecap="round" stroke="' + cat.color +
        '" stroke-dasharray="' + CIRC + '" stroke-dashoffset="' + CIRC + '" transform="rotate(-90 50 50)"/>' +
        '<text class="val" id="v-' + i.id + '" x="50" y="58" text-anchor="middle">50</text></svg>' +
        "<b>" + esc(i.label) + '</b><span class="delta" id="d-' + i.id + '" aria-live="polite"></span>' +
        '<span class="tag ' + cat.cls + '"' + (cat.bg ? ' style="background:' + cat.bg + ";color:" + cat.fg + '"' : "") + ">" + esc(cat.label.split(" and ")[0]) + "</span></div>";
    }).join("");
  }

  /* Shows each decision as on or off, and locks the switches when only MIN_ON decisions are on. */
  function updateSwitches() {
    var onCount = MODEL.decisions.filter(function (d) { return !off[d.id]; }).length;
    var locked = onCount <= MIN_ON;
    MODEL.decisions.forEach(function (d) {
      var box = document.querySelector('.decision[data-decision="' + d.id + '"]');
      var input = box.querySelector("input[data-toggle]");
      var isOff = !!off[d.id];
      box.disabled = isOff;
      box.classList.toggle("is-off", isOff);
      input.checked = !isOff;
      input.disabled = !isOff && locked;
      input.setAttribute("aria-label", (isOff ? "Turn on " : "Turn off ") + d.label);
      input.parentNode.title = input.disabled ? "At least " + MIN_ON + " decisions must stay on." : "";
      box.querySelector(".dec-switch-text").textContent = isOff ? "Off" : "On";
    });
    var note = document.getElementById("decisions-note");
    if (note) {
      note.textContent = onCount === MODEL.decisions.length ?
        "Choose one option for each of the " + onCount + " decisions. Use the switches to leave a decision out." :
        onCount + " of " + MODEL.decisions.length + " decisions are on." + (locked ? " At least " + MIN_ON + " must stay on." : "");
    }
  }

  function render() {
    var r = calculate();
    MODEL.indicators.forEach(function (i) {
      var s = r.scores[i.id];
      document.getElementById("v-" + i.id).textContent = s;
      document.getElementById("r-" + i.id).style.strokeDashoffset = CIRC * (1 - s / 100);
      var d = document.getElementById("d-" + i.id);
      if (prev && prev[i.id] !== s) {
        var diff = s - prev[i.id];
        d.textContent = (diff > 0 ? "▲ " : "▼ ") + signed(diff);
        d.className = "delta " + (diff > 0 ? "up" : "down");
      } else if (!prev) { d.textContent = ""; }
    });
    prev = r.scores;
    show("why", table(["Cause", "Effect on the indicators"], r.why, ["cause", "result"]));
    show("who", table(["Decision", "Who gains and who loses"], r.who, ["decision", "text"]));
    show("trade", table(["Measure", "Result"], r.trade, ["measure", "result"]));
  }

  /* Fills a results table. If its content changed, it flashes briefly, because the tables
     are often below the screen while the options are being clicked. */
  function show(id, html) {
    var el = document.getElementById(id);
    var changed = el.innerHTML !== "" && el.innerHTML !== html;
    el.innerHTML = html;
    if (changed) {
      var box = el.firstChild;
      box.classList.remove("flash");
      void box.offsetWidth;
      box.classList.add("flash");
    }
  }

  /* Tells the team when rows in the Excel tables could not be used as written.
     While the tables are not filled in yet, the demo model is shown quietly. */
  function showStatus(result) {
    var el = document.getElementById("model-status");
    if (result.usedDemo && window.console) { console.info("Simulator: showing the demo model. " + result.reason); }
    if (!el || result.usedDemo || !result.issues.length) { return; }
    el.innerHTML = "<span><b>Some rows in the Excel tables could not be used.</b> Please fix them so the simulator is complete." +
      "<ul>" + result.issues.slice(0, 8).map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") +
      (result.issues.length > 8 ? "<li>And " + (result.issues.length - 8) + " more.</li>" : "") + "</ul></span>";
    el.hidden = false;
  }

  /* The captions follow the model, so they stay right when the team adds or removes items. */
  function showCounts() {
    var nd = MODEL.decisions.length, ni = MODEL.indicators.length;
    var d = document.getElementById("decisions-note"), i = document.getElementById("indicators-note");
    if (d) { d.textContent = "Choose one option for each of the " + nd + (nd === 1 ? " decision." : " decisions."); }
    if (i) { i.textContent = "Each of the " + ni + (ni === 1 ? " indicator is" : " indicators is") + " scored from 0 to 100."; }
  }

  function start() {
    showCounts();
    reset();
    buildDecisions();
    updateSwitches();
    buildGauges();
    render();

    document.getElementById("decisions").addEventListener("change", function (e) {
      if (e.target.type === "radio") { state[e.target.name] = e.target.value; render(); }
      if (e.target.hasAttribute("data-toggle")) {
        off[e.target.getAttribute("data-toggle")] = !e.target.checked;
        updateSwitches();
        render();
      }
    });
    document.getElementById("reset").addEventListener("click", function () {
      reset(); buildDecisions(); updateSwitches(); render();
    });
  }

  ModelLoader.load().then(function (result) {
    MODEL = result.model;
    showStatus(result);
    start();
  });
})();
