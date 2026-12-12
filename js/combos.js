/* All Combinations page (/combos).
   Lists every way to choose one option per decision, with the scores and explanations
   the Simulator would show for it. The scoring below mirrors calculate() in simulator.js:
   if the engine there changes, change it here too.
   Requires site.js, model-config.js, and model-loader.js. */

(function () {
  var combos = [];
  var filters = {};
  var sortKey = "n";
  var ixFilter = "";   /* "", "none", "some", or an interaction's index */
  var off = {};        /* decisions turned off, like the Simulator's switches: { d3: true } */
  var MIN_ON = 2;      /* at least this many decisions must stay on */

  function optionOf(d, id) { return d.options.filter(function (o) { return o.id === id; })[0]; }
  function indicator(id) { return MODEL.indicators.filter(function (i) { return i.id === id; })[0]; }
  function signed(n) { return (n > 0 ? "+" : "−") + Math.abs(n); }

  function effectText(effects) {
    return '<ul class="effect-list">' + Object.keys(effects).filter(function (k) { return effects[k]; }).map(function (k) {
      return "<li>" + esc(indicator(k).label) + ' <span class="' + (effects[k] > 0 ? "pos" : "neg") + '">' + signed(effects[k]) + "</span></li>";
    }).join("") + "</ul>";
  }

  function whoText(text) {
    var parts = esc(text || "Not described yet.").split(/\s*(?=Loses:)/);
    return parts.map(function (p) {
      return '<div class="seg">' + p.trim().replace(/^(Gains:|Loses:)/, "<strong>$1</strong>") + "</div>";
    }).join("");
  }

  /* Same rules as the Simulator: start at the baseline, add each chosen option's effects,
     add each interaction whose conditions all hold, then clamp to 0-100. */
  function calculate(state) {
    var scores = {};
    MODEL.indicators.forEach(function (i) { scores[i.id] = MODEL.baseline; });

    MODEL.decisions.forEach(function (d) {
      if (!state[d.id]) { return; }   /* turned off */
      var o = optionOf(d, state[d.id]);
      Object.keys(o.effects).forEach(function (k) { scores[k] += o.effects[k]; });
    });

    var fired = [];
    MODEL.interactions.forEach(function (ix, n) {
      /* A decision that is off has no option in state, so its interactions never fire. */
      var on = ix.when.every(function (c) { return state[c[0]] === c[1]; });
      if (!on) { return; }
      Object.keys(ix.effects).forEach(function (k) { scores[k] += ix.effects[k]; });
      fired.push(n);
    });

    Object.keys(scores).forEach(function (k) { scores[k] = Math.max(0, Math.min(100, scores[k])); });

    var ranked = MODEL.indicators.slice().sort(function (a, b) { return scores[b.id] - scores[a.id]; });
    var total = MODEL.indicators.reduce(function (s, i) { return s + scores[i.id]; }, 0);
    return {
      scores: scores, fired: fired,
      hi: ranked[0], lo: ranked[ranked.length - 1],
      avg: Math.round(total / MODEL.indicators.length * 10) / 10
    };
  }

  /* Every combination of the decisions that are on, in order: the last decision changes fastest. */
  function enumerate() {
    var list = [{}];
    MODEL.decisions.filter(function (d) { return !off[d.id]; }).forEach(function (d) {
      var next = [];
      list.forEach(function (s) {
        d.options.forEach(function (o) {
          var copy = {};
          Object.keys(s).forEach(function (k) { copy[k] = s[k]; });
          copy[d.id] = o.id;
          next.push(copy);
        });
      });
      list = next;
    });
    return list.map(function (state, n) {
      var r = calculate(state);
      r.n = n + 1;
      r.state = state;
      return r;
    });
  }

  function tradeSentence(c) {
    return "Gains in " + c.hi.label + " come at the expense of " + c.lo.label + " under this set of decisions.";
  }

  function scoreClass(s) { return s <= 30 ? "s-lo" : s >= 70 ? "s-hi" : ""; }

  function decisionCode(d, i) { return /^D\d+$/i.test(d.id) ? d.id.toUpperCase() : "D" + (i + 1); }

  /* The rules a combination uses, one per decision, written like the Excel tables: "D1-O2". */
  function ruleCodes(c) {
    return MODEL.decisions.filter(function (d) { return c.state[d.id]; }).map(function (d) {
      var i = MODEL.decisions.indexOf(d);
      var o = optionOf(d, c.state[d.id]);
      return { code: decisionCode(d, i) + "-O" + (d.options.indexOf(o) + 1), label: d.label + ": " + o.label };
    });
  }

  function interactionNames(c) {
    return c.fired.map(function (n) { return "Interaction " + (n + 1); });
  }

  /* ---- Controls ---- */

  function buildControls() {
    var html = MODEL.decisions.map(function (d, i) {
      return '<div class="combo-filter" data-decision-box="' + esc(d.id) + '"><div class="combo-filter-head">' +
        '<label for="combo-d-' + esc(d.id) + '">' + decisionCode(d, i) + " " + esc(d.label) + "</label>" +
        '<label class="dec-switch"><input type="checkbox" data-toggle="' + esc(d.id) + '" checked>' +
        '<span class="dec-switch-track" aria-hidden="true"></span><span class="dec-switch-text">On</span></label></div>' +
        '<select id="combo-d-' + esc(d.id) + '" data-decision="' + esc(d.id) + '">' +
        '<option value="">Any option</option>' +
        d.options.map(function (o) { return '<option value="' + esc(o.id) + '">' + esc(o.label) + "</option>"; }).join("") +
        "</select></div>";
    }).join("");

    html += '<label class="combo-filter"><span>Interactions</span><select id="combo-ix">' +
      '<option value="">Any</option><option value="some">At least one interaction</option><option value="none">No interactions</option>' +
      MODEL.interactions.map(function (ix, n) {
        var combo = ix.when.map(function (w) {
          var d = MODEL.decisions.filter(function (x) { return x.id === w[0]; })[0];
          return optionOf(d, w[1]).label;
        }).join(" + ");
        return '<option value="' + n + '">Interaction ' + (n + 1) + ": " + esc(combo) + "</option>";
      }).join("") + "</select></label>";

    var sorts = [['n', "Combination number"], ["avg-desc", "Average score, highest first"], ["avg-asc", "Average score, lowest first"]];
    MODEL.indicators.forEach(function (ind) {
      sorts.push([ind.id + "-desc", ind.label + ", highest first"]);
      sorts.push([ind.id + "-asc", ind.label + ", lowest first"]);
    });
    html += '<label class="combo-filter combo-sort"><span>Sort by</span><select id="combo-sort">' +
      sorts.map(function (s) { return '<option value="' + esc(s[0]) + '">' + esc(s[1]) + "</option>"; }).join("") + "</select></label>";

    var box = document.getElementById("combo-filters");
    box.innerHTML = html;
    box.addEventListener("change", function (e) {
      var t = e.target;
      if (t.id === "combo-sort") { sortKey = t.value; }
      else if (t.id === "combo-ix") { ixFilter = t.value; }
      else if (t.hasAttribute("data-decision")) { filters[t.getAttribute("data-decision")] = t.value; }
      else if (t.hasAttribute("data-toggle")) {
        off[t.getAttribute("data-toggle")] = !t.checked;
        rebuild();
        return;
      }
      renderRows();
    });

    document.getElementById("combo-reset").addEventListener("click", function () {
      filters = {};
      sortKey = "n";
      ixFilter = "";
      off = {};
      Array.prototype.forEach.call(box.querySelectorAll("select"), function (s) { s.selectedIndex = 0; });
      rebuild();
    });
    document.getElementById("combo-csv").addEventListener("click", downloadCsv);
  }

  /* Shows each decision filter as on or off, locks the last MIN_ON switches, and disables
     the interactions that cannot fire because one of their decisions is off. */
  function updateSwitches() {
    var onCount = MODEL.decisions.filter(function (d) { return !off[d.id]; }).length;
    var locked = onCount <= MIN_ON;
    MODEL.decisions.forEach(function (d) {
      var box = document.querySelector('[data-decision-box="' + d.id + '"]');
      var input = box.querySelector("input[data-toggle]");
      var isOff = !!off[d.id];
      box.classList.toggle("is-off", isOff);
      box.querySelector("select").disabled = isOff;
      input.checked = !isOff;
      input.disabled = !isOff && locked;
      input.setAttribute("aria-label", (isOff ? "Turn on " : "Turn off ") + d.label);
      input.parentNode.title = input.disabled ? "At least " + MIN_ON + " decisions must stay on." : "";
      box.querySelector(".dec-switch-text").textContent = isOff ? "Off" : "On";
    });
    var ixSel = document.getElementById("combo-ix");
    MODEL.interactions.forEach(function (ix, n) {
      var opt = ixSel.querySelector('option[value="' + n + '"]');
      opt.disabled = ix.when.some(function (w) { return off[w[0]]; });
      if (opt.disabled && ixFilter === String(n)) { ixFilter = ""; ixSel.value = ""; }
    });
  }

  /* Recomputes the list after a decision is turned on or off. */
  function rebuild() {
    combos = enumerate();
    updateSwitches();
    renderRows();
  }

  function onCount() { return MODEL.decisions.filter(function (d) { return !off[d.id]; }).length; }

  /* ---- Table ---- */

  function colCount() { return 1 + MODEL.decisions.length + MODEL.indicators.length + 5; }

  function renderHead() {
    document.getElementById("combo-head").innerHTML = "<tr><th>#</th>" +
      MODEL.decisions.map(function (d, i) { return '<th title="' + esc(d.label) + '">' + decisionCode(d, i) + "<br>" + esc(d.label) + "</th>"; }).join("") +
      MODEL.indicators.map(function (ind) { return '<th class="num">' + esc(ind.label) + "</th>"; }).join("") +
      '<th class="num">Average</th><th>Strongest</th><th>Weakest</th><th>Rules</th><th>Interactions</th></tr>';
  }

  function visible() {
    var list = combos.filter(function (c) {
      var ixOk = ixFilter === "" ? true : ixFilter === "none" ? !c.fired.length : ixFilter === "some" ? c.fired.length > 0 :
        c.fired.indexOf(+ixFilter) !== -1;
      return ixOk && Object.keys(filters).every(function (k) { return !filters[k] || off[k] || c.state[k] === filters[k]; });
    });
    if (sortKey !== "n") {
      var parts = sortKey.split("-"), dir = parts.pop() === "asc" ? 1 : -1, key = parts.join("-");
      list = list.slice().sort(function (a, b) {
        var va = key === "avg" ? a.avg : a.scores[key], vb = key === "avg" ? b.avg : b.scores[key];
        return (va - vb) * dir || a.n - b.n;
      });
    }
    return list;
  }

  function renderRows() {
    var list = visible();
    var on = onCount();
    document.getElementById("combo-count").textContent = "Showing " + list.length + " of " + combos.length + " combinations" +
      (on < MODEL.decisions.length ? ", with " + on + " of " + MODEL.decisions.length + " decisions on" : "") + ". Click a row for the details.";
    document.getElementById("combo-body").innerHTML = list.map(function (c) {
      return '<tr class="combo-row" data-n="' + c.n + '" tabindex="0" aria-expanded="false"><td class="num"><b>' + c.n + "</b></td>" +
        MODEL.decisions.map(function (d) {
          return "<td>" + (c.state[d.id] ? esc(optionOf(d, c.state[d.id]).label) : '<span class="combo-none">Off</span>') + "</td>";
        }).join("") +
        MODEL.indicators.map(function (ind) {
          var s = c.scores[ind.id];
          return '<td class="num ' + scoreClass(s) + '">' + s + "</td>";
        }).join("") +
        '<td class="num">' + c.avg + "</td>" +
        "<td>" + esc(c.hi.label) + " (" + c.scores[c.hi.id] + ")</td>" +
        "<td>" + esc(c.lo.label) + " (" + c.scores[c.lo.id] + ")</td>" +
        '<td class="combo-list">' + ruleCodes(c).map(function (r) { return '<span title="' + esc(r.label) + '">' + r.code + "</span>"; }).join("") + "</td>" +
        '<td class="combo-list">' + (c.fired.length ? interactionNames(c).map(function (x) { return "<span>" + x + "</span>"; }).join("") : '<span class="combo-none">None</span>') + "</td></tr>";
    }).join("") || '<tr><td colspan="' + colCount() + '">No combination matches these filters.</td></tr>';
  }

  function table(head, rows, keys) {
    return '<div class="table-wrap"><table><thead><tr>' + head.map(function (h) { return "<th>" + h + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) {
        if (r.section) { return '<tr class="sub-row"><td colspan="' + keys.length + '">' + r.section + "</td></tr>"; }
        return "<tr>" + keys.map(function (k) { return "<td>" + r[k] + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>";
  }

  /* The same three tables the Simulator shows under "Reading the result". */
  function details(c) {
    var why = [{ section: "Rules" }], who = [];
    MODEL.decisions.forEach(function (d) {
      if (!c.state[d.id]) {
        why.push({ cause: esc(d.label) + ' ➜ <span class="off-note">Turned off</span>', result: '<span class="off-note">Not included in the scores.</span>' });
        return;
      }
      var o = optionOf(d, c.state[d.id]);
      why.push({ cause: esc(d.label) + " ➜ " + esc(o.label), result: effectText(o.effects) });
      who.push({ decision: esc(d.label), text: whoText(o.who) });
    });
    if (c.fired.length) {
      why.push({ section: "Interactions" });
      c.fired.forEach(function (n) {
        var ix = MODEL.interactions[n];
        var combo = ix.when.map(function (w) {
          var d = MODEL.decisions.filter(function (x) { return x.id === w[0]; })[0];
          return esc(optionOf(d, w[1]).label);
        }).join(" + ");
        why.push({ cause: "Interaction " + (n + 1) + ": " + combo, result: effectText(ix.effects) + '<p class="ix-why">' + esc(ix.why) + "</p>" });
      });
    }
    var trade = [
      { measure: "Strongest indicator", result: "<strong>" + esc(c.hi.label) + "</strong> (" + c.scores[c.hi.id] + ")" },
      { measure: "Weakest indicator", result: "<strong>" + esc(c.lo.label) + "</strong> (" + c.scores[c.lo.id] + ")" },
      { measure: "What is traded off", result: esc(tradeSentence(c)) }
    ];
    return '<div class="results combo-details">' +
      '<div class="results-left"><h3>Why the scores changed</h3>' + table(["Cause", "Effect on the indicators"], why, ["cause", "result"]) + "</div>" +
      '<div class="results-col"><div><h3>Who gains, who loses</h3>' + table(["Decision", "Who gains and who loses"], who, ["decision", "text"]) + "</div>" +
      "<div><h3>The trade-off</h3>" + table(["Measure", "Result"], trade, ["measure", "result"]) + "</div></div></div>";
  }

  function toggle(row) {
    var next = row.nextElementSibling;
    if (next && next.classList.contains("combo-detail")) {
      next.parentNode.removeChild(next);
      row.setAttribute("aria-expanded", "false");
      return;
    }
    var c = combos[+row.getAttribute("data-n") - 1];
    row.insertAdjacentHTML("afterend", '<tr class="combo-detail"><td colspan="' + colCount() + '">' + details(c) + "</td></tr>");
    row.setAttribute("aria-expanded", "true");
  }

  /* ---- CSV ---- */

  function csvCell(v) {
    var s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function downloadCsv() {
    var head = ["#"].concat(MODEL.decisions.map(function (d) { return d.label; }), MODEL.indicators.map(function (i) { return i.label; }),
      ["Average", "Strongest indicator", "Weakest indicator", "What is traded off", "Rules", "Interactions"]);
    var rows = visible().map(function (c) {
      return [c.n].concat(
        MODEL.decisions.map(function (d) { return c.state[d.id] ? optionOf(d, c.state[d.id]).label : "Off"; }),
        MODEL.indicators.map(function (i) { return c.scores[i.id]; }),
        [c.avg, c.hi.label + " (" + c.scores[c.hi.id] + ")", c.lo.label + " (" + c.scores[c.lo.id] + ")", tradeSentence(c),
          ruleCodes(c).map(function (r) { return r.code; }).join("; "),
          c.fired.length ? interactionNames(c).join("; ") : "None"]);
    });
    var csv = "﻿" + [head].concat(rows).map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "simulator-combinations.csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.parentNode.removeChild(a); }, 0);
  }

  /* ---- Start ---- */

  function showStatus(result) {
    var el = document.getElementById("model-status");
    var msg = "";
    if (result.usedDemo) {
      msg = "<b>Showing the demo model.</b> " + esc(result.reason || "The Excel tables could not be used.");
    } else if (result.issues.length) {
      msg = "<b>Some rows in the Excel tables could not be used</b>, so some combinations may differ from what the team intended." +
        "<ul>" + result.issues.slice(0, 8).map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") +
        (result.issues.length > 8 ? "<li>And " + (result.issues.length - 8) + " more.</li>" : "") + "</ul>";
    }
    if (!msg) { return; }
    el.insertAdjacentHTML("beforeend", "<span>" + msg + "</span>");
    el.hidden = false;
  }

  ModelLoader.load().then(function (result) {
    MODEL = result.model;
    showStatus(result);
    combos = enumerate();
    buildControls();
    updateSwitches();
    renderHead();
    renderRows();

    var body = document.getElementById("combo-body");
    body.addEventListener("click", function (e) {
      var row = e.target.closest("tr.combo-row");
      if (row) { toggle(row); }
    });
    body.addEventListener("keydown", function (e) {
      if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("combo-row")) {
        e.preventDefault();
        toggle(e.target);
      }
    });
  });
})();
