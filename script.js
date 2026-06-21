var image_root = "http://commons.wikimedia.org/wiki/Special:FilePath/";
$(function(){



(function(){


  /**  notable people disclaimer **/
  const $notice = $('#notice');
  const $reopen = $('#reopen');

  function apply(state){
    if (state === 'closed') { $notice.hide(); $reopen.show(); }
    else { $notice.show(); $reopen.hide(); }
  }

  function send(action){
    $.ajax({
      type: 'GET',
      url: 'controllers/notice_controller.php',
      data: { action, ajax: 1 }
    }).always(function(){
      // persist UI state locally regardless of server response
      localStorage.setItem('noticeState', action === 'close' ? 'closed' : 'open');
      apply(localStorage.getItem('noticeState'));
    });
  }

  // initial state (default open)
  apply(localStorage.getItem('noticeState') || 'open');

  // delegate to document so it works if buttons are added/replaced later
  $(document).on('click', '#close', function(e){
    e.preventDefault();
    send('close');
  });
  $(document).on('click', '#reopen', function(e){
    e.preventDefault();
    send('reopen');
  });
})();

/** send QS to the QS app **/

window.sendQS = function sendQS(){
  let qs  = $('#quickstatement').val().trim();
  qs = qs.split(/\n/).join('||');
  qs = encodeURIComponent(qs);
  const url = "https://quickstatements.toolforge.org/#v1=" + qs;
  const win = window.open(url, '_blank');
  if (win) win.focus();
};




   
 /**  Citoid AJAX **/
  const $input = $('#ref_url');            // your URL input
  const $status = $('#citoid-status');     // optional status element
  let pendingReq = null;
  let timer = null;

  function clearOutput() {
    // wipe your UI fields that show title/lang/authors/pubdate
    $('#ref_title, #ref_lang, #ref_authors, #ref_pubdate').val('');
    $status && $status.text('');
    refreshDatePreviews();
  }

  function fetchCitoid(url) {
    // cancel previous request, if any
    if (pendingReq && pendingReq.readyState !== 4) {
      pendingReq.abort();
    }

    pendingReq = $.getJSON('controllers/citoid_controller.php', { url })
      .done(function (data) {
        if (data && !data.error) {
          $('#ref_title').val(data.title || '');
          $('#ref_lang').val(data.language || '');
          $('#ref_authors').val((data.authors || []).join(', '));
          $('#ref_pubdate').val(data.pubdate || '');
          $status && $status.text('');
          refreshDatePreviews();
        } else {
          clearOutput();
          $status && $status.text(data.error || 'No metadata found');
        }
      })
      .fail(function (xhr) {
        // Ignore aborts (they’re expected when typing/clearing)
        if (xhr.statusText === 'abort') return;
        clearOutput();
        $status && $status.text('Citoid fetch failed');
      });
  }

  function scheduleFetch(raw) {
    // debounce keystrokes
    clearTimeout(timer);
    timer = setTimeout(function () {
      const url = raw.trim();

      // hard stop: empty or not a plausible URL → no request
      if (!url) { 
        clearOutput();
        return;
      }
      // optional lightweight check; adjust to your needs
      if (!/^https?:\/\//i.test(url)) {
        // no request; maybe show a hint
        return;
      }

      fetchCitoid(url);
    }, 300);
  }

  // Trigger on input changes (typing, paste, clear)
  $input.on('input', function () {
    scheduleFetch(this.value);
  });

  // Also handle manual clear button, if you have one
  $('#clear-ref-url').on('click', function (e) {
    e.preventDefault();
    $input.val('');
    clearOutput();
    if (pendingReq && pendingReq.readyState !== 4) pendingReq.abort();
  });





   /**  Get search result for name matches AJAX **/
  
// tiny helper
function esc(s){ return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }


/** select match with existing Wikidata item **/
// Keep your selectOption unchanged
function selectOption() {
  const $item  = $(this);
  const $items = $('#responses').children();
  const qid    = $item.data('qid') || $item.attr('qid');

  // 1) Store QID
  $('#person_QID').val(qid || '');

  // 2) Toggle selection (and A11y)
  $items.removeClass('selected').addClass('option').attr('aria-selected', 'false');
  $item.addClass('selected').removeClass('option').attr('aria-selected', 'true');


  // 3) Open/update the Description panel
  openDescriptionPanel(qid);
}


// ---- caching / indexing ----
// --- globals ---
const activePids          = new Set();   // all PIDs in use
const activeExternalPids  = new Set();   // subset: external-id PIDs
const extInputByPid       = new Map();   // PID -> <input> (external only)

// --- tiny helpers; adapt selectors to your markup ---
function getRowPid($row){
  return String($row.attr('data-pid') || $row.find('.prop_pid').val() || '').toUpperCase();
}
function rowIsExternal($row){
  // Prefer a data-flag you set when toggling; fall back to visibility check:
  return $row.attr('data-type') === 'external' ||
         $row.find('[id^="pv_value_ext_"]:visible').length > 0;
}
function getRowExternalInput($row){
  return $row.find('[id^="pv_value_ext_input_"]')[0] || null;
}

function recomputeActiveIndex(){
  activePids.clear();
  activeExternalPids.clear();
  extInputByPid.clear();

  $('#pv_list .pv-row').each(function(){
    const $r = $(this);
    const pid = getRowPid($r);
    if (!/^P\d+$/.test(pid)) return;

    activePids.add(pid);
    if (rowIsExternal($r)) {
      activeExternalPids.add(pid);
      const el = getRowExternalInput($r);
      if (el) extInputByPid.set(pid, el);
    }
  });

  syncURLtoCurrentPIDs();
}

function currentPIDs(){
  return Array.from(activePids);
}

// debounce to avoid thrash during batch ops (like reindex)
const syncURLtoCurrentPIDs = debounce(() => {
  const p = Array.from(activePids).join('|');
  const url  = new URL(location.href);
  if (activePids.size) url.searchParams.set('property', p);
  else url.searchParams.delete('property');
  history.replaceState(null, '', url.toString());
}, 100);

// simple debounce utility
function debounce(fn, wait){
  let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
}




// helper: collect all external-ID PIDs currently present in the form
function getActiveExternalPids() {
  return Array.from(activeExternalPids);
}

function esc(s){ return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

$('#fullname').on('change', function () {
  const full = $(this).val().trim();
  if (!full) return;

  loadSearchMatches(full, 0, false);

  // 1. split into given names + surname locally
  const { givenParts, surname } = splitNamePartsJS(full);

  // 2. resolve EVERY given name to a QID, assign ordinals 1..n
  if (Array.isArray(givenParts) && givenParts.length) {
    givenParts.forEach((givenNameRaw, idx) => {
      const ordinal = String(idx + 1); // "1", "2", "3", ...

      // ask backend to match this given name string to a Wikidata 'given name' item
      $.getJSON('controllers/query.php', {
        endpoint: 'givenname',
        q: givenNameRaw,
        lang: LANG
      })
      .done(function(list){
        if (Array.isArray(list) && list.length) {
          const hit = list[0];

          // IMPORTANT: use the Wikidata label from backend, not givenNameRaw
          // so capitalization / accents match Wikidata, not the user's typing
          addStatement('P735', hit.qid, (hit.label || givenNameRaw), {
            heuristicQ:    'Q97033143', // inferred from full name
            seriesOrdinal: ordinal,
            refWanted:     false
          });

          // gender inference for ordinal === "1" will come later
        }
      })
      .fail(err => console.error('givenname fail', err));
    });
  }

  // 3. resolve surname to a QID, once
  if (surname) {
    $.getJSON('controllers/query.php', {
      endpoint: 'surname',
      q: surname,
      lang: LANG
    })
    .done(function(list){
      if (Array.isArray(list) && list.length) {
        const hit = list[0];

        // Again: use Wikidata label from backend result, not the raw substring
        addStatement('P734', hit.qid, (hit.label || surname), {
          heuristicQ:    'Q97033143', // inferred from full name
          seriesOrdinal: null,
          refWanted:     false
        });
      }
    })
    .fail(err => console.error('surname fail', err));
  }
});




let lastResults = [];
let searchState = {
  term: '',
  offset: 0,
  limit: 15,
  totalHits: 0,
  hasMore: false,
  loading: false
};

function normalizeMatcherResponse(data) {
  if (Array.isArray(data)) return data;
  if (!data || !Array.isArray(data.matches)) return [];
  return data.matches;
}

function normalizeSearchMeta(data, append) {
  if (!data || Array.isArray(data)) {
    const count = Array.isArray(data) ? data.length : 0;
    return {
      offset: append ? searchState.offset : 0,
      limit: count,
      totalHits: append ? searchState.totalHits : count,
      hasMore: false
    };
  }

  return {
    offset: parseInt(data.offset, 10) || 0,
    limit: parseInt(data.limit, 10) || 0,
    totalHits: parseInt(data.totalHits, 10) || 0,
    hasMore: data.hasMore === true
  };
}

function mergeSearchResults(existing, incoming) {
  const seen = new Set();
  const merged = [];
  for (const item of existing.concat(incoming)) {
    if (!item || !item.qitem || seen.has(item.qitem)) continue;
    seen.add(item.qitem);
    merged.push(item);
  }
  return merged;
}

function loadSearchMatches(term, offset, append) {
  if (searchState.loading) return;

  const full = (term || '').trim();
  if (!full) return;

  searchState.loading = true;
  searchState.term = full;
  renderLoadMoreSearchControl();

  const extp = getActiveExternalPids();
  $.getJSON('controllers/query.php', {
    srsearch: full,
    extp: extp.join(','),
    offset,
    limit: searchState.limit
  })
  .done(data => handleSearchResponse(data, append))
  .fail(err => console.error('srsearch fail', err))
  .always(() => {
    searchState.loading = false;
    renderLoadMoreSearchControl();
  });
}

function handleSearchResponse (data, append){
  const matches = normalizeMatcherResponse(data);
  const meta = normalizeSearchMeta(data, append);
  lastResults = append ? mergeSearchResults(lastResults, matches) : matches;
  searchState.offset = meta.offset + meta.limit;
  searchState.totalHits = meta.totalHits;
  searchState.hasMore = meta.hasMore;
  if (!lastResults.length) return;

  renderSearchResponses(!append || !$('#person_QID').val());
}

function renderSearchResponses(autoSelect) {
  $("#possible_match").show();
  const $responses = $('#responses').empty();
  const filteredResults = filterResultsByEnteredDates(lastResults);
  const selectedQid = $('#person_QID').val();
  const selectedIsVisible = selectedQid && filteredResults.some(item => item.qitem === selectedQid);

  if (!selectedIsVisible) {
    $('#person_QID').val('');
  }

  const $new = $('<li/>', {
    class: `block-2 new-item${selectedIsVisible ? '' : ' selected'}`,
    text:'New item'
  }).on('click', selectOption);
  $responses.append($new[0]);

  renderMatchFilterNote(filteredResults.length, lastResults.length);

  const frag = document.createDocumentFragment();
  for (const item of filteredResults) {
    frag.appendChild(buildSearchResponseItem(item, item.qitem === selectedQid));
  }
  $responses[0].appendChild(frag);
  renderLoadMoreSearchControl();

  if (autoSelect) {
    tryAutoSelectFromForm();
  }
}

function buildSearchResponseItem(item, selected) {
  const li = document.createElement('li');
  li.className = `block-2 option${selected ? ' selected' : ''}`;
  li.setAttribute('qid', item.qitem);

  if (item.imageThumb){
    li.style.backgroundImage = `url('${item.imageThumb}')`;
    li.style.backgroundRepeat = 'no-repeat';
    li.style.backgroundPosition = 'left top';
    li.setAttribute('image','true');
  }

  const years = candidateYearLabel(item);
  const yearText = years ? ` (${esc(years)})` : '';
  const description = item.description_suggest_en_noun ? ` ${esc(item.description_suggest_en_noun)}` : '';
  li.innerHTML = `<a target="_blank" href="https://wikidata.org/wiki/${esc(item.qitem)}">${esc(item.itemLabel || item.qitem)}</a>${yearText}${description}`;
  li.addEventListener('click', selectOption);
  return li;
}

function renderLoadMoreSearchControl() {
  let $wrap = $('#load-more-search');
  if (!$wrap.length) {
    $wrap = $('<div/>', {
      id: 'load-more-search',
      class: 'load-more-search'
    });
    $('#responses').after($wrap);
  }

  $wrap.empty();
  if (!searchState.hasMore && !searchState.loading) return;

  const $button = $('<button/>', {
    type: 'button',
    class: 'button',
    text: searchState.loading ? 'Loading...' : 'Load more search results',
    disabled: searchState.loading
  });

  $button.on('click', function(){
    loadSearchMatches(searchState.term || $('#fullname').val(), searchState.offset, true);
  });
  $wrap.append($button);
}

function renderMatchFilterNote(visibleCount, totalCount) {
  let $note = $('#match-filter-note');
  if (!$note.length) {
    $note = $('<div/>', {
      id: 'match-filter-note',
      class: 'match-filter-note',
      'aria-live': 'polite'
    });
    $('#responses').before($note);
  }

  const hasDateFilter = !!currentDateFilters().dob || !!currentDateFilters().dod;
  if (!hasDateFilter || visibleCount === totalCount) {
    $note.text('');
    return;
  }

  $note.text(`Showing ${visibleCount} of ${totalCount} matches after date filtering.`);
}

function tryAutoSelectFromForm() {
  if (!lastResults.length || !activeExternalPids.size) return;

  // read values directly from cached elements
  const wanted = {};
  for (const pid of activeExternalPids) {
    const el = extInputByPid.get(pid);
    if (!el) continue;
    const v = (el.value || '').trim();
    if (v) wanted[pid] = v;
  }
  const pids = Object.keys(wanted);
  if (!pids.length) return;

  let best = null, bestScore = 0;
  for (const item of filterResultsByEnteredDates(lastResults)) {
    const ext = item.external || {};
    let s = 0;
    for (const pid of pids) if ((ext[pid] || []).includes(wanted[pid])) s++;
    if (s > bestScore) { best = item; bestScore = s; }
    if (bestScore === pids.length) break; // perfect match
  }

  if (best) {
    const $li = $(`#responses li[qid="${best.qitem}"]`);
    if ($li.length) $li.trigger('click');
  }
}




$('#age').on('input', function(){
  this.value = this.value.replace(/[^0-9]/gi, '');
  updateBirthYearPreview();
});

$('#dob, #dod, #ref_pubdate').on('input change', function(){
  updateDeathDatePreview();
  updateBirthYearPreview();
  if (lastResults.length) {
    renderSearchResponses(false);
  }
});

function parseDateForBirthPreview(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;

  let match = value.match(/^([12]\d{3})$/);
  if (match) {
    return {
      date: new Date(Number(match[1]), 0, 1),
      accuracy: 9,
      label: match[1]
    };
  }

  match = value.match(/^([12]\d{3})-(0[1-9]|1[0-2])$/);
  if (match) {
    return {
      date: new Date(Number(match[1]), Number(match[2]) - 1, 1),
      accuracy: 10,
      label: value
    };
  }

  match = value.match(/^([12]\d{3})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
  if (match) {
    return {
      date: new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
      accuracy: 11,
      label: value
    };
  }

  match = value.match(/^([A-Za-z]+)\s+([12]\d{3})$|^([12]\d{3})\s+([A-Za-z]+)$/);
  if (match) {
    const monthName = match[1] || match[4];
    const year = Number(match[2] || match[3]);
    const parsed = new Date(`${monthName} 1, ${year}`);
    if (!Number.isNaN(parsed.getTime())) {
      return {
        date: parsed,
        accuracy: 10,
        label: `${monthName} ${year}`
      };
    }
  }

  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return {
      date: parsed,
      accuracy: 11,
      label: value
    };
  }

  return null;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function addYearsToDate(date, years) {
  const next = new Date(date.getTime());
  next.setFullYear(next.getFullYear() + years);
  return next;
}

function formatYearMonth(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function formatIsoDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function dateFilterFromParsed(parsed) {
  if (!parsed || !parsed.date) return null;
  return {
    year: parsed.date.getFullYear(),
    month: parsed.accuracy >= 10 ? parsed.date.getMonth() + 1 : null,
    day: parsed.accuracy >= 11 ? parsed.date.getDate() : null
  };
}

function currentDateFilters() {
  const dobRaw = ($('#dob').val() || '').trim();
  const dodRaw = ($('#dod').val() || '').trim();
  const pubRaw = ($('#ref_pubdate').val() || '').trim();
  const circaDob = dobRaw.match(/^(?:ca\.?|c\.?|circa|approx\.?|approximately)\s*([12]\d{3})$/i);

  return {
    dob: circaDob
      ? { year: Number(circaDob[1]), month: null, day: null }
      : dateFilterFromParsed(parseDateForBirthPreview(dobRaw)),
    dod: dateFilterFromParsed(deathDateAnchorFromInput(dodRaw, pubRaw))
  };
}

function candidateDateMatchesFilter(candidateRaw, filter) {
  if (!filter || !candidateRaw) return true;
  const candidate = parseDateForBirthPreview(candidateRaw);
  if (!candidate) return true;

  const date = candidate.date;
  if (date.getFullYear() !== filter.year) return false;
  if (filter.month !== null && date.getMonth() + 1 !== filter.month) return false;
  if (filter.day !== null && date.getDate() !== filter.day) return false;
  return true;
}

function yearFromDateString(raw) {
  const parsed = parseDateForBirthPreview(raw);
  return parsed ? parsed.date.getFullYear() : null;
}

function candidateLifeBounds(item) {
  const assumedMaxAge = 110;
  const assumedYearsAfterWorkStart = 80;
  const assumedYearsAfterWorkEnd = 30;
  const birthYear = yearFromDateString(item.dateOfBirth);
  const baptismYear = yearFromDateString(item.dateOfBaptism);
  const deathYear = yearFromDateString(item.dateOfDeath);
  const floruitYear = yearFromDateString(item.floruit);
  const workPeriodStartYear = yearFromDateString(item.workPeriodStart);
  const workPeriodEndYear = yearFromDateString(item.workPeriodEnd);
  const earliest = birthYear !== null
    ? birthYear
    : (baptismYear !== null
      ? baptismYear
      : (workPeriodStartYear !== null ? workPeriodStartYear : floruitYear));
  let latest = deathYear;

  if (latest === null) {
    if (birthYear !== null) {
      latest = birthYear + assumedMaxAge;
    } else if (baptismYear !== null) {
      latest = baptismYear + assumedMaxAge;
    } else if (workPeriodEndYear !== null) {
      latest = workPeriodEndYear + assumedYearsAfterWorkEnd;
    } else if (floruitYear !== null) {
      latest = floruitYear + assumedYearsAfterWorkStart;
    } else if (workPeriodStartYear !== null) {
      latest = workPeriodStartYear + assumedYearsAfterWorkStart;
    }
  }

  if (earliest === null && latest === null) return null;

  return {
    earliest,
    latest
  };
}

function candidateHasLifeEvidenceForYear(item, filter) {
  if (!filter) return true;
  const bounds = candidateLifeBounds(item);
  if (!bounds) return true;
  const year = filter.year;
  if (bounds.earliest !== null && year < bounds.earliest) return false;
  if (bounds.latest !== null && year > bounds.latest) return false;
  return true;
}

function filterResultsByEnteredDates(results) {
  const filters = currentDateFilters();
  if (!filters.dob && !filters.dod) return results;

  return results.filter(item =>
    candidateDateMatchesFilter(item.dateOfBirth, filters.dob) &&
    candidateDateMatchesFilter(item.dateOfDeath, filters.dod) &&
    candidateHasLifeEvidenceForYear(item, filters.dob) &&
    candidateHasLifeEvidenceForYear(item, filters.dod)
  );
}

function candidateYearLabel(item) {
  const birthYear = yearFromDateString(item.dateOfBirth);
  const deathYear = yearFromDateString(item.dateOfDeath);
  if (birthYear || deathYear) {
    return `${birthYear || ''}${deathYear ? '-' + deathYear : ''}`;
  }

  const workStart = yearFromDateString(item.workPeriodStart);
  const workEnd = yearFromDateString(item.workPeriodEnd);
  if (workStart || workEnd) {
    return `work ${workStart || ''}${workEnd ? '-' + workEnd : ''}`;
  }

  const floruit = yearFromDateString(item.floruit);
  if (floruit) return `fl. ${floruit}`;

  const baptismYear = yearFromDateString(item.dateOfBaptism);
  return baptismYear ? `bapt. ${baptismYear}` : '';
}

function startOfLocalDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function resolveLastWeekday(raw, anchorDate) {
  const value = String(raw || '').trim();
  const match = value.match(/^last\s+([A-Za-z]+)\s*$/i);
  if (!match) return null;

  const aliases = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    thuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6
  };
  const key = match[1].toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(aliases, key)) return null;

  const anchor = startOfLocalDay(anchorDate || new Date());
  const target = aliases[key];
  const diff = (anchor.getDay() - target + 7) % 7;
  const resolved = new Date(anchor.getTime());
  resolved.setDate(anchor.getDate() - diff);

  return {
    date: resolved,
    weekday: key === 'thuesday' ? 'Tuesday' : key.charAt(0).toUpperCase() + key.slice(1)
  };
}

function deathDateAnchorFromInput(raw, pubRaw) {
  const pubAnchor = parseDateForBirthPreview(pubRaw);
  const relative = resolveLastWeekday(raw, pubAnchor ? pubAnchor.date : new Date());
  if (relative) {
    return {
      date: relative.date,
      accuracy: 11,
      label: formatIsoDate(relative.date),
      relative
    };
  }

  return parseDateForBirthPreview(raw);
}

function updateDeathDatePreview() {
  const $preview = $('#dod-preview');
  if (!$preview.length) return;

  const dodRaw = ($('#dod').val() || '').trim();
  const pubRaw = ($('#ref_pubdate').val() || '').trim();
  $preview.removeClass('is-warning');

  if (!dodRaw) {
    $preview.text('');
    return;
  }

  const pubAnchor = parseDateForBirthPreview(pubRaw);
  const relative = resolveLastWeekday(dodRaw, pubAnchor ? pubAnchor.date : new Date());
  if (relative) {
    const anchorLabel = pubAnchor ? 'reference publication date' : 'today';
    $preview.text(`Resolved date of death: ${formatIsoDate(relative.date)} (${relative.weekday}, from ${anchorLabel}).`);
    return;
  }

  if (/^last\s+/i.test(dodRaw)) {
    $preview
      .addClass('is-warning')
      .text('Could not resolve that weekday. Try last Tuesday, last Friday, etc.');
  } else {
    $preview.text('');
  }
}

function refreshDatePreviews() {
  updateDeathDatePreview();
  updateBirthYearPreview();
}

function approximateBirthPreview(anchor, age) {
  const derived = addYearsToDate(anchor.date, -age);
  const displayYear = derived.getMonth() < 6
    ? derived.getFullYear() - 1
    : derived.getFullYear();
  const earliest = addYearsToDate(derived, -1);
  const accuracy = anchor.accuracy === 11 ? 10 : anchor.accuracy;

  return {
    displayYear,
    earliest: formatYearMonth(earliest),
    latest: formatYearMonth(derived),
    accuracy
  };
}

function updateBirthYearPreview() {
  const $preview = $('#dob-preview');
  if (!$preview.length) return;

  const age = Number(($('#age').val() || '').trim());
  const dob = ($('#dob').val() || '').trim();
  const dodRaw = ($('#dod').val() || '').trim();
  const pubRaw = ($('#ref_pubdate').val() || '').trim();

  $preview.removeClass('is-warning');

  if (dob) {
    const circa = dob.match(/^(?:ca\.?|c\.?|circa|approx\.?|approximately)\s*([12]\d{3})$/i);
    if (circa) {
      $preview.text(`Approximate birth year will be used as circa ${circa[1]}.`);
      return;
    }
    $preview.text('Date of birth will be used as entered.');
    return;
  }

  if (!Number.isInteger(age) || age <= 0) {
    $preview.text('');
    return;
  }

  const dodAnchor = deathDateAnchorFromInput(dodRaw, pubRaw);
  const pubAnchor = parseDateForBirthPreview(pubRaw);
  const anchor = dodAnchor || pubAnchor;
  const source = dodAnchor ? 'date of death' : (pubAnchor ? 'reference publication date' : '');

  if (!anchor) {
    if (dodRaw || pubRaw) {
      $preview
        .addClass('is-warning')
        .text('Approximate birth year cannot be previewed from this date text.');
    } else {
      $preview.text('');
    }
    return;
  }

  const approx = approximateBirthPreview(anchor, age);
  $preview.text(
    `Approximate birth year from ${source}: ${approx.displayYear} ` +
    `(earliest ${approx.earliest}, latest ${approx.latest}, precision ${approx.accuracy}).`
  );
}

refreshDatePreviews();


   






  const LANG    = document.documentElement.getAttribute('lang') || 'en';
  const IMDb_PID =  'P345';
  const $list   = $('#pv_list');

  /* ------------ external-id normalizers (by PID) ------------ */
// One registry used everywhere

const NORMALIZERS = {
  // IMDb (only humans)
  'P345': s => {
    const m = s.match(/(?:https?:\/\/)?(?:www\.)?imdb\.com\/name\/(nm\d{7,8})\/?/i)
           || s.match(/\b(nm\d{7,8})\b/i);
    return m ? m[1].toLowerCase() : s.trim();
  },
  // ORCID
  'P496': s => {
    s = s.trim();
    const m = s.match(/(?:orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[0-9Xx])/);
    return (m ? m[1] : s.replace(/\s+/g,'')).toUpperCase();
  },
  // VIAF
  'P214': s => {
    const m = s.match(/(?:viaf\.org\/viaf\/)?(\d{6,})/i);
    return m ? m[1] : s.trim();
  },
  // ISNI
  'P213': s => {
    const m = s.match(/(?:isni\.org\/(?:isni\/)?)?([\d Xx-]{15,19})/);
    const id = m ? m[1] : s;
    return id.replace(/[\s-]+/g,'').toUpperCase(); // 16 chars, no dashes
  },
};

// Shared utility for all external-id inputs
function normalizeExternal(pid, raw){
  let s = (raw || '').trim();
  if (!s) return s;
  if (NORMALIZERS[pid]) return NORMALIZERS[pid](s);

  // generic fallback: keep last URL segment, drop query/fragment
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      const seg = u.pathname.split('/').filter(Boolean).pop() || '';
      return seg.replace(/[?#].*$/,'');
    } catch(e) { /* ignore */ }
  }
  return s;
}



  /* ------------ row utilities ------------ */

  // snapshot the first row as a template
  const $template = $list.find('.pv-row').first().clone(false, false);

  function setId($row, oldId, newId){
    let $el = $row.find('#' + oldId);
    if (!$el.length) $el = $row.find(`[id^="${oldId}_"]`).first();
    if ($el.length) $el.attr('id', newId);
    $row.find(`label[for="${oldId}"]`).attr('for', newId);
    $row.find(`label[for^="${oldId}_"]`).attr('for', newId);
  }

  // ensure hidden ID fields exist (so we submit IDs, not labels)
  function ensureHiddenInputs($row, idx){
  if (!$row.find(`input[type="hidden"].prop_pid_${idx}`).length)
    $row.append(`<input type="hidden" class="prop_pid prop_pid_${idx}" name="pv[${idx}][p]">`);

  if (!$row.find(`input[type="hidden"].value_qid_${idx}`).length)
    $row.append(`<input type="hidden" class="value_qid value_qid_${idx}" name="pv[${idx}][v]">`);

  if (!$row.find(`input[type="hidden"].ext_val_${idx}`).length)
    $row.append(`<input type="hidden" class="ext_val ext_val_${idx}" name="pv[${idx}][ext]">`);

  // NEW: heuristic QID (“inferred from ...” source)
  if (!$row.find(`input[type="hidden"].heuristic_${idx}`).length)
    $row.append(`<input type="hidden" class="heuristic_q heuristic_${idx}" name="pv[${idx}][heuristic]">`);

  // NEW: series ordinal for given names
  if (!$row.find(`input[type="hidden"].ordinal_${idx}`).length)
    $row.append(`<input type="hidden" class="ordinal ordinal_${idx}" name="pv[${idx}][ordinal]">`);
}



  function renumberRow($row, idx, keepValues){
    // IDs & names for visible inputs (remove name so they don't submit labels)
    setId($row, 'pv_prop',              `pv_prop_${idx}`);
    setId($row, 'pv_prop_results',      `pv_prop_results_${idx}`);
    setId($row, 'pv_prop_meta',         `pv_prop_meta_${idx}`);
    $row.find(`#pv_prop_${idx}`).removeAttr('name');

    setId($row, 'pv_value_item',        `pv_value_item_${idx}`);
    setId($row, 'pv_value_q',           `pv_value_q_${idx}`);
    setId($row, 'pv_value_results',     `pv_value_results_${idx}`);
    setId($row, 'pv_value_meta',        `pv_value_meta_${idx}`);
    $row.find(`#pv_value_q_${idx}`).removeAttr('name');

    setId($row, 'pv_value_ext',         `pv_value_ext_${idx}`);
    setId($row, 'pv_value_ext_input',   `pv_value_ext_input_${idx}`);
    $row.find(`#pv_value_ext_input_${idx}`).removeAttr('name');

    setId($row, 'pv_ref_0',             `pv_ref_${idx}`);
    $row.find(`#pv_ref_${idx}`).attr('name', `pv[${idx}][ref]`);

    $row.find('.prop_pid, .value_qid, .ext_val, .heuristic_q, .ordinal').remove();
    ensureHiddenInputs($row, idx);


    // clear values & UI
    if (!keepValues) {
      $row.find('input[type="text"]').val('').removeClass('pv-picked');
      $row.find('.pv-suggest').hide().empty();
      $row.find(`#pv_ref_${idx}`).prop('checked', true);
      $row.find(`#pv_value_ext_${idx}`).attr('hidden', true);
      $row.find(`#pv_value_item_${idx}`).attr('hidden', false);
    }
  }



    function toggleValueUI($row, idx, isExternal, suppressFocus){
      const $item = $row.find(`#pv_value_item_${idx}`);
      const $ext  = $row.find(`#pv_value_ext_${idx}`);

      if (isExternal) {
        $item.prop('hidden', true);
        $ext.prop('hidden', false);
        $row.find(`.value_qid_${idx}`).val('');
        $row.find(`#pv_value_q_${idx}`).val('').removeClass('pv-picked');
        $row.find(`#pv_ref_${idx}`).prop('checked', false);
        if (!suppressFocus) $row.find(`#pv_value_ext_input_${idx}`).trigger('focus');
        $row.attr('data-type','external');        // ← keep DOM state in sync
      } else {
        $ext.prop('hidden', true);
        $item.prop('hidden', false);
        $row.find(`.ext_val_${idx}`).val('');
        $row.find(`#pv_value_ext_input_${idx}`).val('').removeClass('pv-picked');
        $row.find(`#pv_ref_${idx}`).prop('checked', true);
        if (!suppressFocus) $row.find(`#pv_value_q_${idx}`).trigger('focus');
        $row.attr('data-type','item');            // ← keep DOM state in sync
      }
      $row.attr('data-type', isExternal ? 'external' : 'item');

      const pid = String($row.attr('data-pid') || $row.data('pid') || '').trim();
      const inputEl = $row.find(`#pv_value_ext_input_${idx}`)[0] || null; // cache input
    }





  /* ------------ typeahead (per input) ------------ */
  function bindSuggest($input, $listEl, endpoint, onPick){
    let timer = null, lastQ = '', activeIdx = -1, items = [];

    function close(){ $listEl.hide().empty(); $input.attr('aria-expanded','false'); items=[]; activeIdx=-1; }
    function setActive(i){
      if (!items.length) return;
      if (i < 0) i = items.length - 1;
      if (i >= items.length) i = 0;
      activeIdx = i;
      $listEl.children().removeClass('is-active')
        .eq(activeIdx).addClass('is-active')
        .get(0).scrollIntoView({ block: 'nearest' });
    }
    function render(data){
      items = data || [];
      $listEl.empty();
      if (!items.length) return close();
      items.forEach(o=>{
        const idBadge = o.id || o.qid || o.qitem || o.value || o.q || '';
        const $li = $('<li/>').addClass('pv-option').attr('role','option')
          .append($('<span class="pv-id"/>').text(idBadge))
          .append($('<div class="pv-label"/>').text(o.label || ''))
          .append($('<div class="pv-desc"/>').text(o.description || ''))
          .on('mousedown', e => { e.preventDefault(); onPick(o); close(); });
        $listEl.append($li);
      });
      activeIdx = 0;
      $listEl.children().eq(0).addClass('is-active');
      $listEl.show(); $input.attr('aria-expanded','true');
    }


    $input.off('input.pv keydown.pv blur.pv');

    $input.on('input.pv', function(){
      const q = $(this).val().trim();
      $(this).removeClass('pv-picked'); // typing means not confirmed
      if (q.length < 2 || q === lastQ){ close(); return; }
      lastQ = q;
      clearTimeout(timer);
      timer = setTimeout(()=>{
        $.getJSON('controllers/query.php', { pv: endpoint, q, lang: LANG })
          .done(render)
          .fail(close);
      }, 140);
    });

    $input.on('keydown.pv', function(e){
      if (!$listEl.is(':visible')) return;
      if (e.key === 'ArrowDown'){ e.preventDefault(); setActive(activeIdx + 1); }
      else if (e.key === 'ArrowUp'){ e.preventDefault(); setActive(activeIdx - 1); }
      else if (e.key === 'Enter'){
        e.preventDefault();
        if (items[activeIdx]) { onPick(items[activeIdx]); close(); }
      } else if (e.key === 'Escape'){ e.preventDefault(); close(); }
    });

    $input.on('blur.pv', ()=> setTimeout(close, 120));
  }



  function wireRow($row, idx){
    const $pIn   = $row.find(`#pv_prop_${idx}`);
    const $pList = $row.find(`#pv_prop_results_${idx}`);
    const $pMeta = $row.find(`#pv_prop_meta_${idx}`);

    const $qIn   = $row.find(`#pv_value_q_${idx}`);
    const $qList = $row.find(`#pv_value_results_${idx}`);
    const $qMeta = $row.find(`#pv_value_meta_${idx}`);

    // ---- Property search (datatype comes from server) ----
    const onPickProp = function(p){
      // p.id = PID, p.label = label, p.datatype = wikibase datatype
      const pickedPid = String(p.id || '').toUpperCase();

      // Guard: allow only one IMDb (P345) in the entire form
      if (pickedPid === IMDb_PID && formAlreadyHasIMDb($row.get(0))) {
        $pMeta.text('IMDb (P345) is already present — only one allowed.');
        $pIn.val('').removeClass('pv-picked');
        return;
      }

      $pIn.val(p.label || p.id).addClass('pv-picked');
      $row.attr('data-pid', pickedPid);   
      $row.find(`.prop_pid_${idx}`).val(p.id);
      $pMeta.text('');

      const isExt = p.datatype === 'external-id';
      toggleValueUI($row, idx, isExt, false);

      const advance = !$pIn.data('noAdvance');
      if (advance) {
        if (isExt) $row.find(`#pv_value_ext_input_${idx}`).trigger('focus');
        else $qIn.trigger('focus');
      }
      $pIn.data('noAdvance', false);
      recomputeActiveIndex();
    };

    bindSuggest($pIn, $pList, 'propsearch', onPickProp);

    // ---- Q-item search ----
    bindSuggest($qIn, $qList, 'itemsearch', function(q){
      const qid = q.id || q.qid || q.qitem || q.value || q.q;
      $qIn.val(q.label || qid).addClass('pv-picked').data('pickedId', qid);
      $row.find(`input[name="pv[${idx}][v]"]`).val(qid);
      $qMeta.text('');
    });

    // Allow raw QID typed; mark picked if it matches Q\d+
    $qIn.off('change.pv').on('change.pv', function(){
      const raw = $(this).val().trim();
      const ok = /^Q\d+$/i.test(raw);
      $row.find(`.value_qid_${idx}`).val(ok ? raw : '');
      $(this).toggleClass('pv-picked', ok);
      $qMeta.text('');
    });

    // ---- External input: normalize + (if IMDb) fetch + store hidden ----
    wireExternalIdField($row, idx);
  }


  /* ------------ boot + prefill + add row ------------ */

  // prepare first row (index 0)
  const $first = $list.find('.pv-row').first();
  renumberRow($first, 0);
  wireRow($first, 0);



  // Add statement
  $('#pv_add_row').off('click.pv').on('click.pv', function(){
    const idx = $list.find('.pv-row').length;
    const $clone = $template.clone(false, false);
    renumberRow($clone, idx, false);
    $list.append($clone);
    wireRow($clone, idx);
  });

  //try to help if there wasn't a selection made 

  $('form').on('submit', function(){
  $('#pv_list .pv-row').each(function(i, row){
    const $r = $(row);
    const $hidV = $r.find(`input[name="pv[${i}][v]"]`);
    const raw   = $r.find(`#pv_value_q_${i}`).val()?.trim() || '';
    const picked= $r.find(`#pv_value_q_${i}`).data('pickedId');

    if (!$hidV.val()) {
      if (/^Q\d+$/.test(raw))      $hidV.val(raw);
      else if (picked)             $hidV.val(picked);
    }
  });
});

function reindexAllRows(){
  const $rows = $('#pv_list .pv-row');
  $rows.each(function(i){
    const $r = $(this);
    // wipe any old dynamic event handlers before rewiring
    $r.find('input, .pv-suggest').off('.pv');
    renumberRow($r, i, true);
    wireRow($r, i);
  });
  recomputeActiveIndex();
}



// Remove handler (delegated so it works for newly added rows)
$(document).off('click.pv', '.pv-remove').on('click.pv', '.pv-remove', function(){
  const $row = $(this).closest('.pv-row');
  $row.remove();
  reindexAllRows();
  syncURLtoCurrentPIDs && syncURLtoCurrentPIDs();
});



/* ===== Server-prefill + URL stickiness for P only ===== */

// Ensure first row is renumbered/wired once
function ensureFirstRowReady(){
  const $listEl = $('#pv_list');
  const $first  = $listEl.find('.pv-row').first();
  // If it still has base IDs, give it index 0 and wire it
  if ($first.find('#pv_prop').length) {
    renumberRow($first, 0);
    wireRow($first, 0);
  }
}

// Apply [{id,label,datatype}] to rows (no values)
function populatePVFromProps(props){
  if (!Array.isArray(props) || !props.length) return;

  const $listEl = $('#pv_list');
  ensureFirstRowReady();

  function applyOne($row, idx, meta){
    const $pIn   = $row.find(`#pv_prop_${idx}`);
    const $pList = $row.find(`#pv_prop_results_${idx}`);

    // 1) label + hidden PID
    $pIn.val(meta.label || meta.id).addClass('pv-picked').data('noAdvance', true);
    $row.find(`.prop_pid_${idx}`).val(meta.id);

    $row.attr('data-pid', meta.id);        // ← critical (P###)

    // 3) flip value UI (this will also update activeExternalPids via toggleValueUI)
    const isExt = meta.datatype === 'external-id';
    toggleValueUI($row, idx, isExt, true); // suppressFocus = true during prefill

    // 4) close stale suggestions
    $pList.hide().empty();
    $pIn.attr('aria-expanded','false');
  }

  // 1) apply to the first existing row
  applyOne($listEl.find('.pv-row').eq(0), 0, props[0]);

  // 2) create + wire + apply the rest
  for (let i = 1; i < props.length; i++){
    const idx  = $listEl.find('.pv-row').length;
    const $row = $template.clone(false, false);
    renumberRow($row, idx);
    $listEl.append($row);
    wireRow($row, idx);
    applyOne($row, idx, props[i]);
  }

  recomputeActiveIndex();

  $('#fullname').focus();
}






// --- Boot: populate from server-provided data ---
$(function(){
  if (Array.isArray(window.PREFILL_PROPS) && window.PREFILL_PROPS.length){
    populatePVFromProps(window.PREFILL_PROPS);
  } else {
    // No GET ?property= → leave as-is (no persistence of other fields)
  }
});

// Save stickiness only when P’s change
$(document)
  .on('click', '#pv_add_row, .pv-remove', function(){
    // let DOM update, then sync
    setTimeout(syncURLtoCurrentPIDs, 0);
  })
  // after your existing prop-pick callback runs it adds .pv-picked; hook that
  .on('input blur', '.pv-prop input[id^="pv_prop_"]', function(){
    if ($(this).hasClass('pv-picked')) syncURLtoCurrentPIDs();
  });





/* IMDB special script */
function formAlreadyHasIMDb(exceptRow) {
  // if the current row is being edited, temporarily ignore its own PID
  if (!exceptRow) return activePids.has(IMDb_PID);

  const pidHere = getRowPid($(exceptRow));
  if (pidHere === IMDb_PID) {
    // we’re editing the IMDb row — it's fine to keep one
    return false;
  }
  // otherwise just check if any row already registered IMDb
  return activePids.has(IMDb_PID);
}

// Maps PID -> human label for the property input
const PID_LABELS = {
  'P106' : 'occupation',
  'P27'  : 'country of citizenship',
  'P19'  : 'place of birth',
  'P20'  : 'place of death',
  'P21'  : 'sex or gender',
  'P734' : 'family name',
  'P735' : 'given name'
  // extend as needed
};

// Maps heuristic QID -> short UI badge text
const HEURISTIC_LABELS = {
  'Q97033143': 'inferred from full name',
  'Q69652498': 'inferred from given name'
  // add more if we introduce other heuristics
};

function renderHeuristicBadge($row, heuristicQ) {
  $row.find('.pv-heuristic-badge').remove();
  if (!heuristicQ) return;

  const txt = HEURISTIC_LABELS[heuristicQ] || 'inferred automatically';
  const $badge = $('<span class="pv-heuristic-badge"></span>').text(txt);
  // for now: stick the badge at the end of the row
  $row.append($badge);
}

function addStatement(pid, qid, label, opts = {}) {
  if (!pid || !qid) return null;

  const {
    refWanted     = false,     // should checkbox "ref" be on
    heuristicQ    = null,      // Q-id describing the inference source, e.g. 'Q97033143'
    seriesOrdinal = null       // e.g. '1', '2', '3' for given names
  } = opts;

  // 1) Avoid duplicates (same P + same Q)
  let exists = false;
  $('#pv_list .pv-row').each(function (i, r) {
    const pVal = $(r).find(`.prop_pid_${i}`).val();
    const vVal = $(r).find(`.value_qid_${i}`).val();
    if (pVal === pid && vVal === qid) { exists = true; return false; }
  });
  if (exists) return null;

  // 2) Reuse empty row or clone a new one
  let $free = null;
  $('#pv_list .pv-row').each(function (i, r) {
    const pVal = $(r).find(`.prop_pid_${i}`).val();
    const vVal = $(r).find(`.value_qid_${i}`).val();
    if (!pVal && !vVal && !$free) $free = $(r);
  });
  if (!$free) {
    const idxNew = $('#pv_list .pv-row').length;
    const $clone = $template.clone(false, false);
    renumberRow($clone, idxNew, false);
    $('#pv_list').append($clone);
    wireRow($clone, idxNew);
    $free = $clone;
  }

  const i2 = $free.index();

  // 3) Fill property field + lock if inferred
  const propLabel = PID_LABELS[pid] || pid;
  $free.find(`#pv_prop_${i2}`)
       .val(propLabel)
       .addClass('pv-picked')
       .prop('readonly', !!heuristicQ)           // lock P if heuristic-created
       .toggleClass('pv-locked', !!heuristicQ);
  $free.find(`.prop_pid_${i2}`).val(pid);

  // Force value side into "item (QID) mode"
  toggleValueUI($free, i2, false, true);

  // 4) Fill value text and hidden QID
  $free.find(`#pv_value_q_${i2}`)
       .val(label)
       .addClass('pv-picked')
       .data('pickedId', qid);
  $free.find(`.value_qid_${i2}`).val(qid);

  // 5) Reference checkbox
  $free.find(`input[name="pv[${i2}][ref]"]`).prop('checked', !!refWanted);

  // 6) Store heuristic + ordinal into hidden inputs for POST
  $free.find(`.heuristic_${i2}`).val(heuristicQ || '');
  $free.find(`.ordinal_${i2}`).val(seriesOrdinal != null ? String(seriesOrdinal) : '');

  // 7) Keep them as DOM attrs too (helps with later cleanup/reindex/export)
  if (heuristicQ) {
    $free.attr('data-heuristic-q', heuristicQ);
  } else {
    $free.removeAttr('data-heuristic-q');
  }
  if (seriesOrdinal != null) {
    $free.attr('data-series-ordinal', String(seriesOrdinal));
  } else {
    $free.removeAttr('data-series-ordinal');
  }

  // 8) Badge in UI, only if inferred
  renderHeuristicBadge($free, heuristicQ);

  // 9) Keep DOM state in sync + recompute activePids/externalPids etc.
  $free.attr('data-pid', pid);
  recomputeActiveIndex();

  return $free;
}





function wireExternalIdField($row, idx){
  const $extIn = $row.find(`#pv_value_ext_input_${idx}`);
  const $hidden= $row.find(`.ext_val_${idx}`);
  let imdbTimer = null, lastNm = '';

  function applyIMDbDataToForm(data){
    if (!data || data.ok !== true) return;

    // full name (only if empty)
    if (!$('#fullname').val().trim() && data.displayName) {
      $('#fullname').val(data.displayName).trigger('change');
    }

      // description (only if empty)
    const currentDesc = $('#description').val().trim();
    if (!currentDesc) {
      if (data.description_suggest_en_bio) {
        $('#description').val(data.description_suggest_en_bio);
      } else if (data.description_suggest_en_noun) {
        $('#description').val(data.description_suggest_en_noun);
      }
    }

    if (data.description_suggest_en_bio) {
      setDescCandidate('imdb_bio', data.description_suggest_en_bio);
      $('#desc_imdb_bio').val(data.description_suggest_en_bio);
    }
    if (data.description_suggest_en_demonym) {
      setDescCandidate('imdb_demonym', data.description_suggest_en_demonym);
      $('#desc_imdb_demonym').val(data.description_suggest_en_demonym);
    }
    if (data.description_suggest_en_noun) {
      setDescCandidate('imdb_noun', data.description_suggest_en_noun);
      $('#desc_imdb_noun').val(data.description_suggest_en_noun);
    }


    if (Array.isArray(data.alias_candidates) && data.alias_candidates.length) {
      showAliasSuggestions(data.alias_candidates);
    }

    
      // populate P106 rows (no duplicates)
    (data.p106 || []).forEach(p => {
      addStatement('P106', p.qid, p.label || p.qid, {
        heuristicQ:    null,   // treat as user-entered for now
        seriesOrdinal: null,
        refWanted:     false
      });
    });

    // Add P27 exactly once (dedupe handled inside addStatement)
    if (data.nationality_qid) {
      addStatement(
        'P27',
        data.nationality_qid,
        data.nationality_label,
        {
          heuristicQ:    null,
          seriesOrdinal: null,
          refWanted:     false
        }
      );
    }




  }



    $extIn.off('input.pv').on('input.pv', function(){
      const pid = $row.find(`.prop_pid_${idx}`).val() || '';
      const normalized = normalizeExternal(pid, this.value || '');
      if (this.value !== normalized) this.value = normalized;

      $hidden.val(normalized);
      $(this).toggleClass('pv-picked', !!normalized);

      // IMDb auto-fetch (nm1234567)
      if (pid === IMDb_PID) {
        const m = normalized.match(/^nm\d{7,8}$/i);
        const nm = m ? m[0].toLowerCase() : '';
        clearTimeout(imdbTimer);
        if (nm && nm !== lastNm) {
          imdbTimer = setTimeout(function(){
            lastNm = nm;
            $.getJSON('controllers/query.php', { endpoint: 'imdb', id: nm })
              .done(applyIMDbDataToForm)
              .fail(()=>{ /* noop */ });
          }, 300);
        }
      }
    });
  }





function showAliasSuggestions(aliases) {
  const $target = $('#alias-suggest-container').empty();
  if (!Array.isArray(aliases) || !aliases.length) return;

  const seen = new Set();
  const fullName = ($('#fullname').val() || '').trim();

  const clean = aliases.filter(a => {
    const s = (a || '').trim();
    if (!s) return false;
    if (fullName && s.localeCompare(fullName, undefined, {sensitivity:'accent'}) === 0) return false;
    const key = s.toLocaleLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!clean.length) return;

  const $panel = $(`
    <div class="alias-panel" id="alias-panel" role="region" aria-label="Suggested aliases">
      <h2 class="alias-title">Suggested aliases:</h2>
      <div class="alias-options"></div>
    </div>
  `);

  const $opts = $panel.find('.alias-options');
  clean.forEach((a, i) => {
    // Wrap <input> inside <label> – simpler, no id/for needed
    const $label = $('<label class="alias-option">');
    const $cb = $('<input>', {
      type: 'checkbox',
      class: 'alias-check',
      name: 'aliases_en[]',   // <-- native submit
      value: a,
      checked: true
    });
    $label.append($cb, document.createTextNode(a));
    $opts.append($label);
  });

  $target.append($panel);
}





// ---- Description candidates + panel ----
const DESC_CANDS = {
  imdb_bio: '',          // highest priority from IMDb (bio-derived)
  imdb_demonym: '',      // demonym + occupation (e.g., "Dutch Wikimedian and photographer")
  imdb_noun: '',         // occupation-only (e.g., "wikimedian and photographer")
  srsearch_demonym: '',  // from selected srsearch result: demonym + occupation
  srsearch_noun: '',     // from selected srsearch result: occupation + "from" + country
  user_input: ''         // from the current #description field
};

function setDescCandidate(key, val){
  if (!key) return;
  const v = (val || '').trim();
  DESC_CANDS[key] = v;
}


// Normalize text for de-duplication (case-insensitive, trim spaces & trailing punctuation)
function normText(s) {
  return String(s || '')
    .trim()
    .replace(/[.;,\s]+$/u, '') // strip common trailing punct/space
    .toLowerCase();
}

function openDescriptionPanel(qid) {
  const selectedItem = (lastResults || []).find(r => r.qitem === qid) || null;

  // 1. Refresh candidates from current UI + selected item
  setDescCandidate('user_input', ($('#description').val() || '').trim());

  if (selectedItem) {
    const { dateOfBirth, dateOfDeath } = selectedItem;
    let yearSuffix = '';
    if (dateOfBirth && dateOfDeath) {
      const y1 = dateOfBirth.slice(0, 4);
      const y2 = dateOfDeath.slice(0, 4);
      yearSuffix = ` (${y1}–${y2})`;
    }

    const addYears = s => (s ? `${s}${yearSuffix}` : '');

    setDescCandidate('srsearch_demonym', addYears(selectedItem.description_suggest_en_demonym));
    setDescCandidate('srsearch_noun',    addYears(selectedItem.description_suggest_en_noun));
  }

  const $wrap = $('#desc-options').empty();

  // 2. Build list (desired order)
  const rawOpts = [];

  if (selectedItem && selectedItem.descriptionEn) {
    rawOpts.push({
      key: 'wikidata_current',
      text: selectedItem.descriptionEn,
      label: 'Current Wikidata description',
      preselect: true
    });
  }

  rawOpts.push(
    { key: 'imdb_bio',         text: DESC_CANDS.imdb_bio,         label: 'From IMDb (bio-derived)' },
    { key: 'imdb_demonym',     text: DESC_CANDS.imdb_demonym,     label: 'From IMDb (demonym + occupation)' },
    { key: 'imdb_noun',        text: DESC_CANDS.imdb_noun,        label: 'From IMDb (occupation + country of birth)' },
    { key: 'srsearch_demonym', text: DESC_CANDS.srsearch_demonym, label: 'From Wikidata properties of selected item' },
    { key: 'srsearch_noun',    text: DESC_CANDS.srsearch_noun,    label: 'From Wikidata properties of selected item' },
    { key: 'user_input',       text: DESC_CANDS.user_input,       label: 'Use my current input' }
  );

  // 3. Deduplicate by normalized text
  const seen = new Map(); // norm -> {key,text,label,preselect}
  rawOpts.forEach(o => {
    const t = (o.text || '').trim();
    if (!t) return;
    const n = normText(t);
    if (!n) return;
    if (!seen.has(n)) {
      seen.set(n, {
        key: o.key,
        text: t,
        label: o.label,
        preselect: !!o.preselect
      });
    }
  });

  const opts = Array.from(seen.values());
  if (!opts.length) {
    $('#replace_description').prop('hidden', true);
    return;
  }

  // 4. Work out which one should start checked
  const defaultKey = (opts.find(o => o.preselect) || opts[0]).key;

  // We'll also keep a reference to the hidden <input id="desc_choice">
  const $hiddenChoice = $('#desc_choice');

  // Helper to sync hidden field based on a radio element
  function syncHiddenFromRadio($radio) {
    const keep = $radio.attr('data-keep') === '1';
    if (keep) {
      // user chose "keep current Wikidata description" → send empty
      $hiddenChoice.val('');
    } else {
      // user chose a new description
      $hiddenChoice.val($radio.attr('data-desc') || '');
    }
  }

  // 5. Render each option as a radio row
  opts.forEach((o, i) => {
    const id = `desc_opt_${o.key}_${i}`;
    const isCurrent = o.preselect === true;

    const $row = $('<div class="desc-option"></div>');

    // We do NOT care about `.val()` for POST anymore.
    // We just need to (a) group radios, (b) know which one is "keep".
    const $radio = $(`
      <input type="radio" name="desc_choice_radio" id="${id}">
    `)
      .attr('data-desc', o.text)          // human text
      .attr('data-keep', isCurrent ? '1' : '0');

    if (o.key === defaultKey) {
      $radio.prop('checked', true);
    }

    const $lbl = $(`
      <label for="${id}">
        <span class="desc-text"></span><br>
        <span class="desc-source"></span>
      </label>
    `);
    $lbl.find('.desc-text').text(o.text);
    $lbl.find('.desc-source').text(o.label);

    $row.append($radio, $lbl);
    $wrap.append($row);
  });

  // 6. After rendering, bind change handler once
  // (You can .off() first to be safe if this panel can re-open.)
  $wrap.off('change.descChoice').on('change.descChoice', 'input[name="desc_choice_radio"]', function() {
    syncHiddenFromRadio($(this));
  });

  // 7. Initialize hidden field to the default selection
  const $initial = $wrap.find('input[name="desc_choice_radio"]:checked');
  if ($initial.length) {
    syncHiddenFromRadio($initial);
  } else {
    // Fallback: nothing checked means no change.
    $hiddenChoice.val('');
  }

  // 8. Mirror the suggestions into the hidden debug fields you already keep
  $('#desc_imdb_bio').val(DESC_CANDS.imdb_bio || '');
  $('#desc_imdb_demonym').val(DESC_CANDS.imdb_demonym || '');
  $('#desc_imdb_noun').val(DESC_CANDS.imdb_noun || '');

  $('#replace_description').prop('hidden', false);
}





// Apply button handler
$(document).off('click', '#desc_apply_btn').on('click', '#desc_apply_btn', function(){
  const chosen = $('input[name="desc_choice_radio"]:checked').val() || '';
  $('#desc_choice').val(chosen);
  if (chosen) {
    $('#description').val(chosen);
    $('#desc_update_checkbox').prop('checked', true);
  }
});



/* --- front end matching of given/fam name */ 

function splitNamePartsJS(full) {
  const tussenvoegsels = [
    "de la", 'van', 'van de', 'van der', 'van den', 'de', 'den', 'der',
    'ter', 'ten', 'op', 'onder', 'in', 'aan', 'te', 'tot', 'uit', 'over',
    'bij', 'von', 'zu', 'del', 'di', 'ó'
    // add more here; 
  ];

  const parts = full.trim().split(/\s+/u).filter(Boolean);
  const total = parts.length;
  if (total < 2) {
    return {
      givenParts: parts,        // ["Cher"] or ["Plato"]
      surname: ''               // no separate surname
    };
  }

  // start surname with last token
  const surnameParts = [ parts[total - 1] ];
  let i = total - 2;

  // try to prepend a tussenvoegsel of length 2 or 1
  if (i >= 0) {
    // we'll try 2-word match first, then 1-word
    for (let len = 2; len >= 1; len--) {
      if (i - len + 1 < 0) continue;
      const maybe = parts.slice(i - len + 1, i + 1).join(' ');
      if (tussenvoegsels.includes(maybe.toLowerCase())) {
        // prepend those words
        surnameParts.unshift(...parts.slice(i - len + 1, i + 1));
        i -= len;
        break;
      }
    }
  }

  const surname = surnameParts.join(' ');
  const givenParts = parts.slice(0, total - surnameParts.length);

  return { givenParts, surname };
}




});
