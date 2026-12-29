// The planner and dashboard share the same in-memory form. Only these fields
// are sent to the API. The checkout form never participates in a save.
const planFields = {
  destination: destinationSelect, startDate: qs("#start-date"), style: qs("#planner-style"),
  pickup: qs("#pickup-point"), arrivalDetails: qs("#arrival-details"), mustSee: qs("#must-see"),
  accessibility: accessibilityLevelSelect, accessibilityNotes: accessibilityNotesInput,
  roomCategory: roomCategorySelect, roomView: roomViewSelect, bedType: bedTypeSelect,
  transport: transportSelect, specialRequest: qs("#special-request")
};
const budgetFields = {
  budgetMin: tripBudgetMinInput, budgetMax: tripBudgetMaxInput,
  mealMin: mealBudgetMinInput, mealMax: mealBudgetMaxInput
};

function readTrip(estimate) {
  const plan = {};
  for (const [key, field] of Object.entries(planFields)) plan[key] = field.value;
  for (const [key, field] of Object.entries(budgetFields)) plan[key] = field.value === "" ? null : field.valueAsNumber;
  const { adults, children, seniors } = travelerComposition();
  return {
    ...plan, adults, children, seniors, days: estimate.days, customDuration: durationSelect.value === "custom",
    tier: estimate.tier, hotel: hotelSelect.value, rooms: estimate.rooms || 1, roomCountAutomatic,
    vehicleType: estimate.vehicle?.type || "", vehicleModel: estimate.vehicle ? vehicleModelSelect.value : "",
    vehicles: estimate.vehicleCount || 1, vehicleCountAutomatic, fineDining: fineDiningInput.checked,
    appliedMealAllowance, appliedBestFitOverage, itineraryCustomized, itinerary: itineraryPlans,
    meals: mealPlans.map(({ day, meal, restaurant, preference }) => ({ day, meal, restaurant, preference })),
    estimate: estimate.total
  };
}

function restoreTrip(plan) {
  for (const [key, field] of Object.entries({ ...planFields, ...budgetFields })) field.value = plan[key] ?? "";
  durationSelect.value = plan.customDuration ? "custom" : String(plan.days);
  qs("#custom-days").value = String(plan.days);
  adultInput.value = plan.adults;
  childInput.value = plan.children;
  seniorInput.value = plan.seniors;
  fineDiningInput.checked = plan.fineDining;
  appliedMealAllowance = plan.appliedMealAllowance;
  appliedBestFitOverage = plan.appliedBestFitOverage;
  // Populate dependent options before assigning their saved values.
  chooseTier(plan.tier);
  roomCountAutomatic = plan.roomCountAutomatic;
  syncHotels();
  hotelSelect.value = plan.hotel;
  roomCountInput.value = plan.rooms;
  syncTransportFields();
  if (plan.transport !== "none") {
    vehicleTypeSelect.value = plan.vehicleType;
    syncVehicleModels();
    vehicleModelSelect.value = plan.vehicleModel;
  }
  vehicleCountAutomatic = plan.vehicleCountAutomatic;
  vehicleCountInput.value = plan.vehicles;
  mealPlans = plan.meals.map(meal => ({ ...meal, id: meal.day + meal.meal }));
  itineraryPlans = plan.itinerary;
  itineraryCustomized = plan.itineraryCustomized;
}

const dashboard = qs(".dashboard");
const tripList = qs("#trip-list");
const emptyLibrary = qs(".library-empty");
const dashboardMessage = qs(".dashboard-content > [data-auth-status]");
const saveButtons = qsa("[data-save-trip]");
const requestButton = qs("#save-request");
let pendingSave = null;
let plannerVersion = 0;
let libraryVersion = 0;
let activeView = "trips";

function updateSaveControls() {
  qs("#save-caption").textContent = editingTripId
    ? l("Save changes to update the trip in your account.", "บันทึกการเปลี่ยนแปลงเพื่ออัปเดตทริปในบัญชีของคุณ")
    : l("Save your itinerary and notes to your account, even without a budget.", "บันทึกแผนเที่ยวและบันทึกย่อได้แม้ยังไม่ระบุงบประมาณ");
  qs("#open-saved-trips").hidden = !editingTripId;
  qs("#open-saved-trips").textContent = l("My trips", "ทริปของฉัน");
  for (const button of saveButtons) {
    qs("span", button).textContent = editingTripId ? l("Save changes", "บันทึกการเปลี่ยนแปลง") : l("Save trip", "บันทึกทริป");
  }
}

function showLibrary(view) {
  const opener = plannerModal.classList.contains("open") ? plannerReturnFocus : document.activeElement;
  if (plannerModal.classList.contains("open")) closeModal(plannerModal);
  activeView = view;
  openAccount(opener);
}

async function savePlan(asRequest = false) {
  const version = plannerVersion;
  await authReady;
  if (version !== plannerVersion || !plannerModal.classList.contains("open")) return;
  const estimate = calculateEstimate();
  // A draft can be saved before either budget has been decided.
  const invalid = Array.from(plannerForm.elements).find(field => field.willValidate && !field.validity.valid
    && !(field.validity.valueMissing && [tripBudgetMinInput, tripBudgetMaxInput].includes(field)));
  if (invalid) {
    if (asRequest) qs(".back-to-plan").click();
    tripEditor.reveal(invalid);
    return;
  }
  if (!currentUser) {
    pendingSave = { asRequest };
    qs("#signin-prompt").textContent = asRequest
      ? l("Sign in to save this test booking request.", "เข้าสู่ระบบเพื่อบันทึกคำขอจองทดสอบ")
      : l("Sign in to save this trip to your account.", "เข้าสู่ระบบเพื่อบันทึกทริปนี้ในบัญชีของคุณ");
    openAccount();
    return;
  }
  const path = asRequest ? "/trips/requests" : editingTripId ? "/trips/" + editingTripId : "/trips";
  const method = !asRequest && editingTripId ? "PUT" : "POST";
  const tripId = editingTripId;
  const ownerId = currentUser.id;
  const body = JSON.stringify(readTrip(estimate));
  const buttons = [...saveButtons, requestButton];
  if (requestButton.disabled) return;
  buttons.forEach(button => { button.disabled = true; });
  try {
    const result = await requestJson(path, { method, body });
    if (version !== plannerVersion) return;
    if (asRequest) {
      showLibrary("bookings");
      showToast(l("Test request saved in My bookings.", "บันทึกคำขอทดสอบในการจองของฉันแล้ว"));
    } else {
      editingTripId = result.trip?.id || result.id;
      updateSaveControls();
      showToast(l("Trip saved. Open My trips from your account.", "บันทึกทริปแล้ว เปิดทริปของฉันในบัญชีของคุณ"));
    }
  } catch (error) {
    // The session expired while planning. Keep this copy in memory only until
    // the user signs back in or dismisses the prompt.
    if (error.status === 401 && !currentUser && !accountModal.classList.contains("open")) {
      pendingSave = { ownerId, trip: { id: tripId, plan: JSON.parse(body) } };
      qs("#signin-prompt").textContent = l("Sign in with the same account to recover your edits.", "เข้าสู่ระบบด้วยบัญชีเดิมเพื่อกู้คืนการแก้ไข");
      openAccount(plannerReturnFocus);
      return;
    }
    showToast(error.message);
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
}

saveButtons.forEach(button => button.addEventListener("click", () => savePlan()));
requestButton.addEventListener("click", () => savePlan(true));
qs("#open-saved-trips").addEventListener("click", () => showLibrary("trips"));
plannerModal.addEventListener("planneropen", () => {
  plannerVersion++;
  updateSaveControls();
});
plannerModal.addEventListener("modalclosed", () => { plannerVersion++; });

function element(tag, copy, className = "") {
  const node = document.createElement(tag);
  node.textContent = copy;
  node.className = className;
  return node;
}

function actionButton(label, className, handler) {
  const button = element("button", label, className);
  button.type = "button";
  button.addEventListener("click", handler);
  return button;
}

function startPlanning(trip) {
  const opener = accountReturnFocus;
  closeModal(accountModal);
  openPlanner({ fresh: true, trip, opener });
}

async function loadDetails(id, button, display) {
  const version = libraryVersion;
  button.disabled = true;
  try {
    const { trip } = await requestJson("/trips/" + id);
    if (version === libraryVersion) display(trip);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

function bookingDetails(trip) {
  const details = document.createElement("details");
  const summary = element("summary", l("View itinerary", "ดูแผนเที่ยว"));
  details.append(summary);
  details.addEventListener("toggle", () => {
    if (!details.open || details.children.length > 1) return;
    loadDetails(trip.id, summary, ({ plan }) => {
      details.append(element("p", localizedStyle(plan.style) + " · " + localizedTierLabel(plan.tier)));
      for (const item of plan.itinerary) {
        const day = l("Day " + item.day, "วันที่ " + item.day);
        details.append(element("p", day + " · " + [item.morning, item.afternoon, item.evening].join(" · ")));
      }
    });
  });
  return details;
}

async function removeTrip(trip, button) {
  const draft = trip.status === "draft";
  const message = draft
    ? l("Delete this saved trip to ", "ลบทริปที่บันทึกไว้ไปยัง ")
    : l("Cancel this test request for ", "ยกเลิกคำขอทดสอบสำหรับ ");
  if (!window.confirm(message + trip.destination + "?")) return;
  const version = libraryVersion;
  button.disabled = true;
  try {
    await requestJson("/trips/" + trip.id + (draft ? "" : "/cancel"), { method: draft ? "DELETE" : "POST" });
    if (version !== libraryVersion) return;
    if (editingTripId === trip.id) resetPlanner();
    showToast(draft ? l("Trip deleted.", "ลบทริปแล้ว") : l("Test request cancelled.", "ยกเลิกคำขอทดสอบแล้ว"));
    selectView(activeView);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

function tripCard(trip) {
  const card = element("article", "", "trip-card");
  const date = new Date(trip.startDate + "T00:00:00");
  const tile = document.createElement("time");
  tile.dateTime = trip.startDate;
  const month = date.toLocaleDateString(currentLanguage === "th" ? "th-TH" : "en-GB", { month: "short" });
  tile.append(element("span", month), String(date.getDate()));
  const info = document.createElement("div");
  const guests = currentLanguage === "th" ? trip.travelers + " คน" : trip.travelers + (trip.travelers === 1 ? " guest" : " guests");
  info.append(element("h4", trip.destination), element("p", formatTripDateRange(trip.startDate, trip.days)),
    element("p", guests + " · " + l("Est. ", "ประมาณ ") + formatTHB(trip.estimate)));
  const actions = element("div", "", "trip-actions");
  card.append(tile, info, actions);
  if (trip.status === "draft") {
    actions.append(actionButton(l("Edit trip", "แก้ไขทริป"), "button", event => loadDetails(trip.id, event.currentTarget, startPlanning)),
      actionButton(l("Delete", "ลบ"), "trip-link", event => removeTrip(trip, event.currentTarget)));
  } else {
    const pending = trip.status === "pending";
    actions.append(element("span", pending ? l("Pending", "รอดำเนินการ") : l("Cancelled", "ยกเลิกแล้ว"), "booking-status " + trip.status));
    if (pending) actions.append(actionButton(l("Cancel request", "ยกเลิกคำขอ"), "trip-link", event => removeTrip(trip, event.currentTarget)));
    card.append(bookingDetails(trip));
  }
  return card;
}

async function selectView(view) {
  const version = ++libraryVersion;
  activeView = view;
  for (const tab of qsa("[data-view]", dashboard)) tab.setAttribute("aria-pressed", String(tab.dataset.view === view));
  showAuthMessage(dashboardMessage, "");
  qs("#profile-settings").hidden = view !== "profile";
  qs("#trip-library").hidden = view === "profile";
  if (view === "profile") return;
  const drafts = view === "trips";
  qs("#library-title").textContent = drafts ? l("Saved trips", "ทริปที่บันทึก") : l("Test requests", "คำขอทดสอบ");
  qs("#library-caption").textContent = drafts
    ? l("Return to a plan to edit your itinerary and refresh the estimate.", "เปิดทริปเพื่อแก้ไขแผนเที่ยวและคำนวณราคาใหม่")
    : l("For testing only. These requests stay in your account and make no reservations.", "คำขอทดสอบจะอยู่ในบัญชีของคุณเท่านั้น ไม่มีการจองจริง");
  emptyLibrary.hidden = true;
  tripList.replaceChildren(element("p", l("Loading…", "กำลังโหลด…")));
  try {
    const { trips } = await requestJson("/trips");
    if (version !== libraryVersion) return;
    const records = trips.filter(trip => (trip.status === "draft") === drafts);
    tripList.replaceChildren(...records.map(tripCard));
    if (!records.length) {
      emptyLibrary.hidden = false;
      qs("h4", emptyLibrary).textContent = drafts ? l("Where to first?", "เริ่มที่ไหนดี?") : l("No requests yet", "ยังไม่มีคำขอ");
      qs("p", emptyLibrary).textContent = drafts
        ? l("Choose a destination and select Save trip in the planner. Your first trip will appear here.", "เลือกจุดหมายแล้วกดบันทึกทริปในหน้าวางแผน ทริปแรกของคุณจะแสดงที่นี่")
        : l("Review a trip and choose Save test booking request to see it here.", "ตรวจสอบทริปแล้วเลือกบันทึกคำขอจองทดสอบเพื่อดูที่นี่");
    }
  } catch (error) {
    if (version !== libraryVersion) return;
    showAuthMessage(dashboardMessage, error.message);
    tripList.replaceChildren(actionButton(l("Try again", "ลองอีกครั้ง"), "trip-link", () => selectView(view)));
  }
}

qs("#new-trip").addEventListener("click", () => startPlanning());
qsa("[data-view]", dashboard).forEach(button => button.addEventListener("click", () => selectView(button.dataset.view)));

function localizeDashboard() {
  for (const item of qsa("[data-th]", dashboard)) {
    item.dataset.en ??= item.textContent;
    item.textContent = l(item.dataset.en, item.dataset.th);
  }
  updateSaveControls();
}

document.addEventListener("languagechange", localizeDashboard);
document.addEventListener("authchange", ({ detail: { user, previousUser } }) => {
  const dialog = qs(".account-modal");
  dialog.classList.toggle("has-account", Boolean(user));
  dialog.setAttribute("aria-labelledby", user ? "traveler-name" : "account-title");
  qs(".traveler-initial").textContent = user?.name[0]?.toUpperCase() || "";
  qs("#profile-name").value = user?.name || "";
  qs("#profile-email").value = user?.email || "";
  qs("#password-email").value = user?.email || "";
  if (previousUser && previousUser.id !== user?.id) {
    libraryVersion++;
    tripList.replaceChildren();
    activeView = "trips";
    if (plannerModal.classList.contains("open")) closeModal(plannerModal);
    resetPlanner();
    qs("#password-form").reset();
    for (const form of authForms) form.reset();
    for (const message of qsa("[data-auth-status]", accountModal)) showAuthMessage(message, "");
  }
  if (accountModal.classList.contains("open")) {
    if (!user) qs("[data-account-tab].active").focus();
    else if (!previousUser && !pendingSave && !qs("[data-auth-form] [type=submit]:disabled")) selectView(activeView);
  }
});

accountModal.addEventListener("accountopen", () => {
  qs(".account-modal > small").hidden = Boolean(pendingSave);
  if (currentUser) {
    localizeDashboard();
    qs("#profile-name").value = currentUser.name;
    selectView(activeView);
  }
});
accountModal.addEventListener("modalclosed", () => {
  libraryVersion++;
  activeView = "trips";
  for (const message of qsa("[data-auth-status]", dashboard)) showAuthMessage(message, "");
  qs("#signin-prompt").textContent = l("Save your journey and return whenever you are ready.", "บันทึกทริปแล้วกลับมาได้เมื่อคุณพร้อม");
  const action = pendingSave;
  pendingSave = null;
  if (!action || !currentUser) return;
  if (action.trip) {
    if (action.ownerId === currentUser.id) {
      openPlanner({ trip: action.trip, opener: accountReturnFocus });
      showToast(l("Edits recovered. Save again to keep them.", "กู้คืนการแก้ไขแล้ว โปรดบันทึกอีกครั้ง"));
    }
    return;
  }
  savePlan(action.asRequest);
});

for (const form of qsa("#profile-settings form")) {
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const status = qs("[data-auth-status]", form);
    const data = Object.fromEntries(new FormData(form));
    const password = form.id === "password-form";
    if (password && data.newPassword !== data.confirmPassword) {
      showAuthMessage(status, l("The passwords do not match.", "รหัสผ่านไม่ตรงกัน"));
      return;
    }
    delete data.confirmPassword;
    const user = currentUser;
    setBusy(form, true);
    showAuthMessage(status, "");
    try {
      const result = await requestJson(password ? "/auth/password" : "/auth/profile", {
        method: "PUT", body: JSON.stringify(data)
      });
      if (currentUser?.id !== user.id) return;
      if (password) form.reset();
      else setAuthenticatedUser(result.user);
      showAuthMessage(status, password ? l("Password changed.", "เปลี่ยนรหัสผ่านแล้ว") : l("Profile saved.", "บันทึกโปรไฟล์แล้ว"), false);
    } catch (error) {
      showAuthMessage(status, error.message);
    } finally {
      setBusy(form, false);
    }
  });
}
