/* Builds the simulator model from the Excel tables, so the team only edits Excel.

   The simulator and the How the Model Works page read the SAME four files:
     02-decision-variables-options.xlsx   decision variables and their options
     03-consequence-indicators.xlsx                   the consequences (indicators)
     04-rules.xlsx                        what each option does to each consequence
     05-interactions.xlsx                 extra effects for a specific pair of options

   Rules the Excel files must follow (columns are found by their header text,
   so the column order does not matter):

   02-decision-variables-options.xlsx
     "Decision variable"  the name of the decision.
     "Description"        optional, a short line shown under the decision name.
     "Option 1", "Option 2", ...   one option per cell. The first line is the option
                          name. An optional second line (Alt+Enter) is a short description.
                          Each decision needs at least two options.

   03-consequence-indicators.xlsx
     "Indicator"          the consequence name.
     "Dimension"          Equity, Governance, Sustainability, or anything else.
     "What it measures"   a short explanation.

   04-rules.xlsx   (one row per option)
     "Rule"               the decision and option, by code or by name. The code is the "#"
                          of the decision in the options file (D1, D2, ...) and the number of
                          the option (O1 is "Option 1"). Examples: "D3-O2" or "D3: O2",
                          "D3-O2: Top factors shown to staff", or just "Transparency: Top
                          factors shown to staff". Names written next to a code are for people
                          to read; the code only looks at D# and O#.
                          Never renumber decisions or options once rules use them.
     "Effect on the indicators"   one effect per line, like "Accountability -15".
                          Use the exact indicator names. Do not use commas inside a name.
     "Who gains and who loses"    optional, shown in the simulator.

   05-interactions.xlsx
     "Applies when"       two or more lines like "D3-O1: Black box" ("D3: O1" works
                          too) or "Transparency: Black box".
     "Extra effect"       same format as the rule effects.
     "Justification"      why the pair matters.

   A cell that says "To be added" counts as empty. If the files are not filled in yet,
   the simulator falls back to the demo model in model-config.js. Problems found in the
   files are listed on the Simulator page so the team can fix them.

   Requires assets/vendor/xlsx.full.min.js, site.js, and model-config.js first. */

var ModelLoader = (function () {
  /* If you rename a file, change its path here too. */
  var FILES = {
    decisions: "assets/tables/02-decision-variables-options.xlsx",
    indicators: "assets/tables/03-consequence-indicators.xlsx",
    rules: "assets/tables/04-rules.xlsx",
    interactions: "assets/tables/05-interactions.xlsx"
  };

  /* TEMPORARY: decisions listed here are still being written, so their problems are not
     reported on the Simulator page. Their options still show; they just have no effect yet.
     Remove the name from this list (use [] when empty) once the decision is finished. */
  var IGNORE_UNFINISHED = ["Where it runs"];
  /* TEMPORARY: set to false once the placeholder rows in the Excel files are replaced. */
  var IGNORE_PLACEHOLDERS = true;

  function text(v) { return String(v === undefined || v === null ? "" : v).replace(/\r/g, "").trim(); }
  function isBlank(v) { var t = text(v); return t === "" || /^to be added$/i.test(t); }
  function norm(v) { return text(v).replace(/\s+/g, " ").toLowerCase(); }
  function fileName(path) { return path.split("/").pop(); }

  /* Reads the first sheet of an Excel file into { head: [...], rows: [[...], ...] }. */
  function readSheet(path) {
    return fetch(path, { cache: "no-cache" })
      .then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.arrayBuffer(); })
      .then(function (buf) {
        var wb = XLSX.read(buf, { type: "array" });
        var all = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
        return { head: (all[0] || []).map(text), rows: all.slice(1) };
      });
  }

  function findCol(head, pattern, fallback) {
    for (var i = 0; i < head.length; i++) { if (pattern.test(head[i])) { return i; } }
    return fallback === undefined ? -1 : fallback;
  }

  /* Colors for the dimension labels. The three the assignment requires keep their own color;
     any other dimension takes the next color in EXTRA_COLORS. */
  var KNOWN_COLORS = {
    equity: { color: "#0f7f8c", bg: "#dff1f1", fg: "#0a5f6b" },
    governance: { color: "#2f6db5", bg: "#e1ebf8", fg: "#214f8a" },
    computing: { color: "#3c9a5f", bg: "#e0f1e6", fg: "#27693f" },
    sustainability: { color: "#3c9a5f", bg: "#e0f1e6", fg: "#27693f" }
  };
  var EXTRA_COLORS = [
    { color: "#c98a1b", bg: "#f6e9d2", fg: "#7a5410" },
    { color: "#7b5ea7", bg: "#ece5f5", fg: "#523a78" },
    { color: "#c0506b", bg: "#f8e1e7", fg: "#8a2f47" },
    { color: "#5b7083", bg: "#e4eaef", fg: "#3b4c5a" }
  ];

  /* A dimension that matches "test" gets exactly this label and color on the gauges. */
  var LABEL_OVERRIDES = [
    { test: /privacy/i, label: "Privacy Rights" },
    { test: /professional responsibility/i, label: "Professional Responsibility" }
  ];

  /* The label shown on a gauge comes from LABEL_OVERRIDES. A dimension with no entry there
     uses its first word, for example "Equity and social justice" -> "Equity". Dimensions
     with the same label share one color. Returns the key of the category in model.categories. */
  function categoryOf(dimension, categories) {
    var dim = text(dimension);
    var word = dim.split(/[\s,;:]+/)[0];
    var colorOf = null;
    if (!word) { word = "Other"; }
    for (var n = 0; n < LABEL_OVERRIDES.length; n++) {
      if (LABEL_OVERRIDES[n].test.test(dim)) { word = LABEL_OVERRIDES[n].label; colorOf = LABEL_OVERRIDES[n].colorOf; break; }
    }
    var key = word.toLowerCase();
    if (!categories[key]) {
      var used = Object.keys(categories).filter(function (k) { return !categories[k].fixed; }).length;
      var c = KNOWN_COLORS[colorOf || key] || EXTRA_COLORS[used % EXTRA_COLORS.length];
      categories[key] = { label: word.charAt(0).toUpperCase() + word.slice(1), cls: "", color: c.color, bg: c.bg, fg: c.fg, fixed: !!KNOWN_COLORS[colorOf || key] };
    }
    return key;
  }

  /* "Accountability -15" lines -> { c2: -15 }. Problems are added to issues. */
  function parseEffects(cell, indicators, issues, where) {
    var effects = {};
    if (isBlank(cell)) { return effects; }
    text(cell).split(/[\n;,]+/).forEach(function (piece) {
      piece = text(piece);
      if (!piece) { return; }
      var m = /^(.*?)\s*([+\-−–])\s*(\d+(?:\.\d+)?)$/.exec(piece);
      if (!m) { issues.push(where + ': "' + piece + '" is not in the form "Indicator name +10".'); return; }
      var ind = indicators.filter(function (i) { return norm(i.label) === norm(m[1]); })[0];
      if (!ind) { issues.push(where + ': there is no indicator named "' + text(m[1]) + '".'); return; }
      effects[ind.id] = (effects[ind.id] || 0) + (m[2] === "+" ? 1 : -1) * parseFloat(m[3]);
    });
    return effects;
  }

  /* Splits a rule label into its decision part and its option part.
     Two lines: first line = decision, the rest = option. One line: split at the first colon. */
  function splitChoice(label) {
    /* "D1-O1" is the same as "D1: O1", so "D1-O1: Order of Arrival" works too. */
    var t = text(label).replace(/^\s*(D\s*\d+)\s*[-–]\s*(O\s*\d+)/i, "$1: $2"), nl = t.indexOf("\n");
    if (nl >= 0) { return [t.slice(0, nl), t.slice(nl + 1)]; }
    var c = t.indexOf(":");
    return c >= 0 ? [t.slice(0, c), t.slice(c + 1)] : null;
  }

  /* Removes a leading code such as "D3" or "O2" and the punctuation after it. */
  function afterCode(part, letter) {
    var re = letter === "D" ? /^D\s*\d+\s*[:.\-–)]*/i : /^O\s*\d+\s*[:.\-–)]*/i;
    return text(part).replace(re, "").replace(/\s+/g, " ").trim();
  }

  /* Finds a decision and option from a rule label. The label can use codes or names:
       "D3: O2" or "D3-O2"                   codes only
       "D3-O2: Top factors shown to staff"    code, with a name for humans (ignored)
       "Transparency: Top factors shown to staff"                          names only
     When a code is given only the code is read. Any name written after it is for humans and
     is ignored, so a typo or an old name there can never break a row. */
  function findChoice(model, label, issues, where) {
    var parts = splitChoice(label), shown = text(label).replace(/\s+/g, " ");
    if (!parts) { issues.push(where + ': "' + shown + '" is not in the form "D1: O2" or "Decision variable: Option".'); return null; }
    var dCode = /^\s*D\s*(\d+)\b/i.exec(parts[0]), oCode = /^\s*O\s*(\d+)\b/i.exec(parts[1]);
    var d, o;

    if (dCode) {
      d = model.decisions.filter(function (x) { return x.code === parseInt(dCode[1], 10); })[0];
      if (!d) { issues.push(where + ": there is no decision variable D" + dCode[1] + " in the decisions file."); return null; }
    } else {
      d = model.decisions.filter(function (x) { return norm(x.label) === norm(parts[0]); })[0];
      if (!d) { issues.push(where + ': there is no decision variable named "' + text(parts[0]) + '".'); return null; }
    }

    if (oCode) {
      o = d.options.filter(function (x) { return x.code === parseInt(oCode[1], 10); })[0];
      if (!o) { issues.push(where + ": " + d.label + " has no option O" + oCode[1] + "."); return null; }
    } else {
      o = d.options.filter(function (x) { return norm(x.label) === norm(parts[1]); })[0];
      if (!o) { issues.push(where + ': "' + d.label + '" has no option named "' + text(parts[1]) + '".'); return null; }
    }
    return { decision: d, option: o };
  }

  function buildIndicators(sheet, model, issues) {
    var cLabel = findCol(sheet.head, /^indicator|^consequence/i, 0);
    var cDim = findCol(sheet.head, /dimension/i, 1);
    var cMeaning = findCol(sheet.head, /measure|mean/i, 2);
    sheet.rows.forEach(function (row) {
      var label = isBlank(row[cLabel]) ? "" : text(row[cLabel]);
      if (!label) { return; }
      model.indicators.push({
        id: "c" + (model.indicators.length + 1), label: label,
        category: categoryOf(row[cDim], model.categories), meaning: isBlank(row[cMeaning]) ? "" : text(row[cMeaning])
      });
    });
  }

  function buildDecisions(sheet, model, issues) {
    var cName = findCol(sheet.head, /decision/i, 1);
    var cHint = findCol(sheet.head, /^description|controls/i);
    var cCode = findCol(sheet.head, /^(#|id|code)$/i);
    var optCols = [];
    sheet.head.forEach(function (h, i) { if (/^option\s*\d/i.test(h)) { optCols.push(i); } });
    sheet.rows.forEach(function (row, n) {
      var name = isBlank(row[cName]) ? "" : text(row[cName]);
      if (!name) { return; }
      /* The code D1, D2 ... comes from the "#" column, or from the row order if there is none. */
      var codeNum = cCode >= 0 ? parseInt(text(row[cCode]).replace(/\D/g, ""), 10) : NaN;
      if (isNaN(codeNum)) { codeNum = n + 1; }
      var options = [];
      optCols.forEach(function (c) {
        if (isBlank(row[c])) { return; }
        var lines = text(row[c]).split(/\n/).map(text).filter(Boolean);
        options.push({
          id: "o" + (options.length + 1), code: parseInt(sheet.head[c].replace(/\D/g, ""), 10) || c, label: lines[0], blurb: lines.slice(1).join(" "),
          effects: {}, who: ""
        });
      });
      if (options.length < 2) {
        issues.push('Decision variable "' + name + '" needs at least two options, so it was left out.');
        return;
      }
      model.decisions.push({
        id: "d" + (model.decisions.length + 1), code: codeNum, label: name,
        hint: cHint >= 0 && !isBlank(row[cHint]) ? text(row[cHint]) : "", options: options
      });
    });
  }

  /* True if a rule or interaction label points at a decision listed in IGNORE_UNFINISHED. */
  function isUnfinished(model, label) {
    var parts = splitChoice(label);
    if (!parts) { return false; }
    /* TEMPORARY: starter rows that say "Decision B: Option 2" or "D2: O1: Placeholder" are placeholders. */
    if (IGNORE_PLACEHOLDERS && (/^\s*Decision\s+[A-Z]\s*$/i.test(parts[0]) ||
        /placeholder/i.test(afterCode(parts[0], "D") + " " + afterCode(parts[1], "O")))) { return true; }
    var code = /^\s*D\s*(\d+)\b/i.exec(parts[0]);
    return model.decisions.some(function (d) {
      return IGNORE_UNFINISHED.some(function (n) { return norm(n) === norm(d.label); }) &&
        (code ? d.code === parseInt(code[1], 10) : norm(d.label) === norm(parts[0]));
    });
  }

  function buildRules(sheet, model, issues) {
    var cRule = findCol(sheet.head, /^rule/i, 0);
    var cEffect = findCol(sheet.head, /effect/i, 1);
    var cWho = findCol(sheet.head, /who gains/i);
    sheet.rows.forEach(function (row, n) {
      if (isBlank(row[cRule])) { return; }
      var where = "04-rules.xlsx, row " + (n + 2);
      if (isUnfinished(model, row[cRule])) { return; }
      var choice = findChoice(model, row[cRule], issues, where);
      if (!choice) { return; }
      choice.option.effects = parseEffects(row[cEffect], model.indicators, issues, where);
      choice.option.who = cWho >= 0 && !isBlank(row[cWho]) ? text(row[cWho]) : "";
      choice.option.hasRule = true;
    });
    model.decisions.forEach(function (d) {
      if (IGNORE_UNFINISHED.some(function (n) { return norm(n) === norm(d.label); })) { return; }
      d.options.forEach(function (o) {
        if (!o.hasRule) { issues.push('04-rules.xlsx has no rule for "' + d.label + ": " + o.label + '".'); }
      });
    });
  }

  function buildInteractions(sheet, model, issues) {
    var cWhen = findCol(sheet.head, /applies/i, 1);
    var cEffect = findCol(sheet.head, /effect/i, 2);
    var cWhy = findCol(sheet.head, /justification|why/i, 3);
    sheet.rows.forEach(function (row, n) {
      if (isBlank(row[cWhen])) { return; }
      var where = "05-interactions.xlsx, row " + (n + 2);
      var lines = text(row[cWhen]).split(/\n/).map(function (l) { return text(l).replace(/,$/, ""); }).filter(Boolean);
      if (lines.length === 1) { lines = lines[0].split(/,\s*(?=[^,:]+:)/); }
      if (lines.some(function (l) { return isUnfinished(model, l); })) { return; }
      var when = [], ok = true;
      lines.forEach(function (l) {
        var c = findChoice(model, l, issues, where);
        if (c) { when.push([c.decision.id, c.option.id]); } else { ok = false; }
      });
      if (!ok) { return; }
      if (when.length < 2) { issues.push(where + ": an interaction needs two or more choices in \"Applies when\"."); return; }
      model.interactions.push({
        id: "i" + (model.interactions.length + 1), when: when,
        effects: parseEffects(row[cEffect], model.indicators, issues, where),
        why: cWhy >= 0 && !isBlank(row[cWhy]) ? text(row[cWhy]) : ""
      });
    });
  }

  /* Returns a promise for { model, issues, usedDemo }. Never rejects. */
  function load() {
    var demo = window.MODEL;
    function fallback(reason, issues) {
      return { model: demo, issues: issues || [], usedDemo: true, reason: reason };
    }
    if (typeof XLSX === "undefined") { return Promise.resolve(fallback("The Excel reader did not load.")); }

    return Promise.all([
      readSheet(FILES.decisions), readSheet(FILES.indicators), readSheet(FILES.rules), readSheet(FILES.interactions)
    ]).then(function (s) {
      var issues = [];
      var model = { baseline: demo.baseline, categories: {}, indicators: [], decisions: [], interactions: [] };
      buildIndicators(s[1], model, issues);
      buildDecisions(s[0], model, issues);
      if (!model.indicators.length || !model.decisions.length) {
        return fallback("The decision variables and indicators are not filled in yet.");
      }
      buildRules(s[2], model, issues);
      buildInteractions(s[3], model, issues);
      return { model: model, issues: issues, usedDemo: false };
    }).catch(function (err) {
      return fallback("The Excel tables could not be loaded. If you opened the file directly, start a local server instead.");
    });
  }

  return { load: load, files: FILES };
})();
