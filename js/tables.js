/* Loads Excel tables from assets/tables/ and renders them as HTML tables.

   Usage in any page (load assets/vendor/xlsx.full.min.js and site.js first):
       <div data-table="assets/tables/04-rules.xlsx"></div>
   Add data-columns="3" to the div to show only the first 3 columns.
   Empty columns at the right end of the sheet are ignored.

   How the Excel files are read:
     - Only the FIRST sheet is used. Row 1 is the header row.
     - Press Alt+Enter inside a cell to start a new line.
     - A cell with an Excel hyperlink becomes a link. You can also type
       [link text](https://example.com) inside a cell. Use [link text](#section-id)
       to link to a section on the same page.
     - Lines that start with "- " are shown as bullet points.
     - Text between double asterisks, like **this**, is shown in bold.
     - Any cell that contains "to be added" is shown in red italics.
   The file name becomes a CSS class (04-rules.xlsx -> t-04-rules) for column widths. */

(function () {
  function inline(text) {
    var s = esc(text);
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\[([^\]]+)\]\((#[A-Za-z0-9_-]+)\)/g, '<a href="$2">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/&lt;br\s*\/?&gt;/gi, "<br>");
    /* Lines that start with "- " become a bullet list; other lines are joined with line breaks. */
    var out = "", list = false, first = true;
    s.split(/\r?\n/).forEach(function (line) {
      var m = /^\s*-\s+(.*)$/.exec(line);
      if (m) {
        out += (list ? "" : "<ul>") + "<li>" + m[1] + "</li>";
        list = true;
      } else {
        out += (list ? "</ul>" : (first ? "" : "<br>")) + line;
        list = false;
      }
      first = false;
    });
    return out + (list ? "</ul>" : "");
  }

  function safeUrl(url) {
    return /^(https?:|mailto:)/i.test(url) ? url : "";
  }

  /* Turns one worksheet cell into HTML. */
  function cellHtml(cell) {
    if (!cell || cell.v === undefined || cell.v === null) { return ""; }
    var text = typeof cell.v === "string" ? cell.v : String(cell.w !== undefined ? cell.w : cell.v);
    var html = inline(text);
    var url = cell.l && cell.l.Target ? safeUrl(cell.l.Target) : "";
    if (url && html.indexOf("<a ") === -1) {
      html = '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + html + "</a>";
    } else if (/to be added/i.test(text) && !url) {
      html = "<em>" + html + "</em>";
    }
    return html;
  }

  function parse(ws) {
    if (!ws || !ws["!ref"]) { return null; }
    var range = XLSX.utils.decode_range(ws["!ref"]);
    var rows = [];
    for (var r = range.s.r; r <= range.e.r; r++) {
      var row = [], empty = true;
      for (var c = range.s.c; c <= range.e.c; c++) {
        var html = cellHtml(ws[XLSX.utils.encode_cell({ r: r, c: c })]);
        if (html !== "") { empty = false; }
        row.push(html);
      }
      if (!empty) { rows.push(row); }
    }
    if (rows.length < 2) { return null; }
    /* Excel often keeps formatted but empty columns after the real ones. Drop columns on the
       right that are empty in every row, so they do not take up space on the page. */
    var last = 0;
    rows.forEach(function (row) {
      for (var c = row.length - 1; c >= 0; c--) { if (row[c] !== "") { last = Math.max(last, c); break; } }
    });
    rows = rows.map(function (row) { return row.slice(0, last + 1); });
    return { head: rows[0], rows: rows.slice(1) };
  }

  /* Extra layout for the rules table only. The Excel file is not changed.
     - Rule: the decision line and the option line are shown as two parts with a divider.
     - Who gains and who loses, How the weight was set: each paragraph (separated by a blank
       line in the cell) is a part with a divider. "Gains:" and "Loses:" are bold, and so is the
       start of each weight paragraph, for example "Fairness of access -5:". */
  function formatRules(t) {
    function parts(html, splitter, boldStart) {
      return html.split(splitter).map(function (p) { return p.replace(/^(<br>|\s)+|(<br>|\s)+$/g, ""); })
        .filter(function (p) { return p !== ""; })
        .map(function (p) { return '<div class="seg">' + (boldStart ? boldStart(p) : p) + "</div>"; }).join("");
    }
    var BLANK = /(?:<br>\s*){2,}/;
    /* The bold label always sits on its own line, and the text that follows starts on the next line,
       whether or not the Excel cell already has a line break after the label. */
    var AFTER = "\\s*(?:<br>\\s*)*";
    var kinds = t.head.map(function (h) {
      h = h.replace(/<[^>]*>/g, "").trim().toLowerCase();
      return h === "rule" ? "rule" : h === "who gains and who loses" ? "who" : h === "how the weight was set" ? "weight" :
        h.indexOf("assumption") === 0 ? "assume" : "";
    });
    t.rows = t.rows.map(function (row) {
      return row.map(function (cell, i) {
        if (kinds[i] === "rule") { return parts(cell, /<br>/); }
        if (kinds[i] === "who") {
          return parts(cell, BLANK, function (p) { return p.replace(new RegExp("^(Gains|Loses):" + AFTER, "i"), "<strong>$1:</strong><br>"); });
        }
        if (kinds[i] === "weight") {
          return parts(cell, BLANK, function (p) { return p.replace(new RegExp("^(.*?[+\\-\\u2212\\u2013]\\s*\\d+(?:\\.\\d+)?:)" + AFTER), "<strong>$1</strong><br>"); });
        }
        if (kinds[i] === "assume") {
          return parts(cell, BLANK, function (p) { return p.replace(new RegExp("^(Assumption|Limitation):" + AFTER, "i"), "<strong>$1:</strong><br>"); });
        }
        return cell;
      });
    });
    return t;
  }

  /* Interactions table: the two options in "Applies when" are shown as separate lines with space between. */
  function formatInteractions(t) {
    var col = t.head.map(function (h) { return h.replace(/<[^>]*>/g, "").trim().toLowerCase(); }).indexOf("applies when");
    if (col < 0) { return t; }
    t.rows = t.rows.map(function (row) {
      row[col] = row[col].split(/(?:<br>\s*)+/).map(function (p) { return p.trim(); })
        .filter(function (p) { return p !== ""; })
        .map(function (p) { return '<div class="seg">' + p + "</div>"; }).join("");
      return row;
    });
    return t;
  }

  function render(el, t) {
    /* data-columns="3" shows only the first 3 columns of the file. */
    var limit = parseInt(el.getAttribute("data-columns"), 10);
    if (limit > 0) {
      t = { head: t.head.slice(0, limit), rows: t.rows.map(function (r) { return r.slice(0, limit); }) };
    }
    var name = el.getAttribute("data-table").split("/").pop().replace(/\.xlsx$/, "");
    if (name === "04-rules") { t = formatRules(t); }
    if (name === "05-interactions") { t = formatInteractions(t); }
    el.innerHTML = '<div class="table-wrap t-' + esc(name) + '"><table><thead><tr>' +
      t.head.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>" +
      t.rows.map(function (r) {
        return "<tr>" + r.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>";
  }

  function fail(el, path) {
    el.innerHTML = '<div class="table-wrap"><p class="table-error">The table ' + esc(path) +
      " could not be loaded. If you opened this file directly, start a local server instead (see the README).</p></div>";
  }

  document.querySelectorAll("[data-table]").forEach(function (el) {
    var path = el.getAttribute("data-table");
    if (typeof XLSX === "undefined") { fail(el, path); return; }
    /* "no-cache" makes the browser re-check the file, so uploaded edits show up right away. */
    fetch(path, { cache: "no-cache" })
      .then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.arrayBuffer(); })
      .then(function (buf) {
        var wb = XLSX.read(buf, { type: "array" });
        var t = parse(wb.Sheets[wb.SheetNames[0]]);
        if (t) { render(el, t); } else { fail(el, path); }
      })
      .catch(function () { fail(el, path); });
  });
})();
