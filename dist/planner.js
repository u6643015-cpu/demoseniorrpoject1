// The form owns the trip data. This controller only tracks which part is visible.
const tripEditor = (() => {
  let step = "basics";
  let day = 1;
  let fixing = false;
  const narrow = matchMedia("(max-width: 820px)");

  function togglePreview(expanded) {
    plannerForm.classList.toggle("show-preview", expanded);
    qs("#show-estimate").setAttribute("aria-expanded", String(expanded));
    qs(".plan-editor").inert = expanded;
  }

  function updateActions() {
    const last = step === "itinerary";
    const first = step === "basics";
    const review = qs("#review-trip-button");
    const fix = qs("#plan-fix");
    const reviewMode = last || fixing;
    const missingBudget = !tripBudgetMinInput.value || !tripBudgetMaxInput.value;
    const blocked = review.disabled || missingBudget;
    qs("#plan-map").hidden = !first;
    qs("#plan-back").hidden = first;
    qs("#plan-next").hidden = reviewMode;
    review.hidden = !reviewMode || blocked;
    fix.hidden = !reviewMode || !blocked;
    fix.textContent = missingBudget ? l("Set budget", "ตั้งงบประมาณ") : l("Check details", "ตรวจสอบข้อมูล");
    const next = qs('[data-step="' + step + '"]').nextElementSibling;
    if (next) qs("#plan-next span").textContent = l("Next · ", "ถัดไป · ") + qs("span", next).textContent;
  }

  function show(name, returnToReview = false) {
    step = name;
    fixing = returnToReview;
    togglePreview(false);
    for (const panel of qsa("[data-panel]", plannerForm)) panel.hidden = panel.dataset.panel !== step;
    for (const tab of qsa("[data-step]", plannerForm)) {
      if (tab.dataset.step === step) tab.setAttribute("aria-current", "step");
      else tab.removeAttribute("aria-current");
    }
    updateActions();
    qs(".plan-editor").scrollTop = 0;
    if (step === "itinerary") selectDay(day);
    if (plannerModal.classList.contains("open")) {
      const title = qs("[data-panel]:not([hidden]) h3");
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  }

  function open(name) {
    day = 1;
    qs("#arrival-options").open = [qs("#arrival-details").value, accessibilityNotesInput.value,
      accessibilityLevelSelect.value !== "none", qs("#pickup-point").selectedIndex !== 0].some(Boolean);
    qs("#budget-recommendations").open = false;
    qs(".cost-help").open = false;
    qs(".trip-preview").scrollTop = 0;
    show(name);
  }

  function reveal(field, review = false) {
    show(field.closest("[data-panel]").dataset.panel, review);
    const disclosure = field.closest("details");
    if (disclosure) disclosure.open = true;
    field.focus();
    field.reportValidity();
  }

  function checkPlan() {
    const invalid = qs("input:invalid, select:invalid, textarea:invalid", plannerForm);
    if (invalid) {
      reveal(invalid, true);
      return false;
    }
    if (!qs("#review-trip-button").disabled) return true;
    // A half-filled meal allowance or an over-budget total can be outside
    // native input validation, so take the traveler to the relevant field.
    const meal = (mealBudgetMinInput.value === "") !== (mealBudgetMaxInput.value === "");
    const target = meal ? (mealBudgetMinInput.value ? mealBudgetMaxInput : mealBudgetMinInput) : tripBudgetMaxInput;
    reveal(target, true);
    showToast(meal ? qs("#meal-budget-status").textContent : qs("#estimate-budget-alert").textContent);
    return false;
  }

  function selectDay(value) {
    day = Math.min(Math.max(1, value), itineraryPlans.length || 1);
    qsa(".itinerary-day").forEach((card, i) => { card.hidden = i + 1 !== day; });
    qsa("#trip-days button").forEach((button, i) => button.setAttribute("aria-pressed", String(i + 1 === day)));
    qs("#previous-day").disabled = day <= 1;
    qs("#next-day").disabled = day >= itineraryPlans.length;
    const active = qs('#trip-days [aria-pressed="true"]');
    if (active && step === "itinerary") {
      const row = qs("#trip-days");
      row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
    }
  }

  function dayDate(number) {
    const start = qs("#start-date").value;
    if (!start) return "";
    const date = new Date(start + "T12:00:00");
    date.setDate(date.getDate() + number - 1);
    return date.toLocaleDateString(currentLanguage === "th" ? "th-TH" : "en-GB",
      { weekday: "short", day: "numeric", month: "short" });
  }

  function renderDays() {
    const buttons = itineraryPlans.map(item => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = l("Day ", "วันที่ ") + item.day;
      const label = document.createElement("small");
      label.textContent = dayDate(item.day);
      button.append(label);
      button.onclick = () => selectDay(item.day);
      return button;
    });
    qs("#trip-days").replaceChildren(...buttons);
    selectDay(day);
  }

  function updateCounters(composition) {
    for (const group of qsa(".party-counter")) {
      const input = qs("input", group);
      const label = qs("label", group).textContent;
      for (const button of qsa("button", group)) {
        const add = button.dataset.amount === "1";
        button.setAttribute("aria-label", (add ? l("Add ", "เพิ่ม") : l("Remove ", "ลด")) + label);
        button.disabled = add ? composition.total >= 12 : Number(input.value) <= Number(input.min);
      }
    }
  }

  function updateEstimate(estimate, range) {
    const { travelers, days, planSubtotal, activitySubtotal, hotelSubtotal, transportSubtotal, websiteTotal,
      mealAllowance, hasMealBudget, total } = estimate;
    const start = qs("#start-date").value;
    const city = destinationSelect.value;
    const art = destinationExperienceType();
    const asset = "assets/thailand.svg#" + (art === "heritage" ? "city" : art);
    if (qs("#trip-artwork").getAttribute("href") !== asset) qs("#trip-artwork").setAttribute("href", asset);
    qs("#preview-city").textContent = city;
    qs("#preview-dates").textContent = formatTripDateRange(start, days);
    qs("#estimate-note").textContent = currentLanguage === "th" ? travelers + " คน · " + days + " วัน"
      : travelers + (travelers === 1 ? " traveler" : " travelers") + " · " + days + (days === 1 ? " day" : " days");
    qs("#cost-package").textContent = formatTHB(planSubtotal);
    qs("#cost-hotel").textContent = formatTHB(hotelSubtotal);
    qs("#cost-transport").textContent = formatTHB(transportSubtotal);
    qs("#cost-food").textContent = hasMealBudget ? formatTHB(mealAllowance) : l("Separate", "จ่ายแยก");
    qs("#cost-details").textContent = l("The package includes ", "แพ็กเกจรวม ") + formatTHB(activitySubtotal)
      + l(" for activities. Estimated payment to Twar Mal is ", " สำหรับกิจกรรม ยอดประมาณการที่ชำระให้ Twar Mal คือ ") + formatTHB(websiteTotal);
    qs("#price-each").textContent = formatTHB(Math.round(total / travelers)) + l(" per traveler", " ต่อคน");
    qs("#show-estimate strong").textContent = formatTHB(total);
    const balance = qs("#budget-balance");
    balance.hidden = range.invalid || !range.hasMaximum;
    if (!balance.hidden) {
      const remaining = range.maximum - total;
      qs("meter", balance).value = Math.min(1, total / range.maximum);
      balance.classList.toggle("over", remaining < 0);
      qs("span", balance).textContent = formatTHB(Math.abs(remaining)) +
        (remaining < 0 ? l(" over budget", " เกินงบ") : l(" left in your budget", " คงเหลือในงบ"));
    }
    updateActions();
  }

  function localize() {
    qsa("[data-plan-th]").forEach(element => {
      element.dataset.planEn ??= element.textContent;
      element.textContent = l(element.dataset.planEn, element.dataset.planTh);
    });
    qs(".plan-steps").setAttribute("aria-label", l("Planning steps", "ขั้นตอนวางแผน"));
    qs("#previous-day").setAttribute("aria-label", l("Previous day", "วันก่อนหน้า"));
    qs("#next-day").setAttribute("aria-label", l("Next day", "วันถัดไป"));
  }

  function init() {
    // Enter in a single-line field should never skip the remaining steps.
    plannerForm.addEventListener("keydown", event => {
      if (event.key !== "Enter" || event.isComposing || event.target.tagName !== "INPUT") return;
      event.preventDefault();
      if (event.target.id === "restaurant-name") qs("#add-meal").click();
      else event.target.blur();
    });
    for (const button of qsa("[data-step]", plannerForm)) button.onclick = () => show(button.dataset.step);
    qs("#plan-next").onclick = () => {
      const invalid = qs("[data-panel]:not([hidden]) :is(input,select,textarea):invalid", plannerForm);
      if (invalid && !(step === "budget" && invalid.validity.valueMissing)) return reveal(invalid);
      show(qs('[aria-current="step"]', plannerForm).nextElementSibling.dataset.step);
    };
    qs("#plan-back").onclick = () => show(qs('[aria-current="step"]', plannerForm).previousElementSibling.dataset.step);
    qs("#plan-fix").onclick = checkPlan;
    qs("#print-trip").onclick = () => window.print();
    qs("#previous-day").onclick = () => selectDay(day - 1);
    qs("#next-day").onclick = () => selectDay(day + 1);
    qs("#show-estimate").onclick = () => togglePreview(!plannerForm.classList.contains("show-preview"));
    narrow.addEventListener("change", () => togglePreview(false));
    qs("#start-date").addEventListener("input", () => { renderDays(); calculateEstimate(); });
    for (const button of qsa(".party-counter button")) {
      button.onclick = () => {
        const input = qs("input", button.parentElement);
        input.stepUp(Number(button.dataset.amount));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      };
    }
    localize();
    document.addEventListener("languagechange", () => { localize(); updateActions(); });
  }

  return { init, show, open, reveal, checkPlan, updateCounters, updateEstimate, renderDays, dayDate, selectDay, get day() { return day; } };
})();
