const filterGroup = document.querySelector("[data-review-filters]");

const reservationFilterGroup = document.querySelector("[data-reservation-filters]");
const reservationDialog = document.querySelector("[data-reservation-dialog]");

if (reservationDialog) {
  const eventSelect = reservationDialog.querySelector("[data-reservation-event-select]");
  const seatsInput = reservationDialog.querySelector("[data-reservation-seats]");
  const seatsHelp = reservationDialog.querySelector("[data-reservation-seats-help]");
  const form = reservationDialog.querySelector("form");
  const submit = form.querySelector('[type="submit"]');
  let original = null;
  const statusSelect = form.elements.namedItem("nextStatus");
  const statusLabels = { accepted: "Confirmée", rejected: "Refusée", cancelled: "Annulée", pending: "En attente" };
  let overflow = 0;

  function updateReservationSeatLimit() {
    const available = Number(eventSelect.selectedOptions[0]?.dataset.remainingSeats);
    const held = ["pending", "accepted"].includes(original?.status) && original.eventId === eventSelect.value;
    const remainingSeats = available + (held ? original.seats : 0);
    const status = statusSelect.disabled ? "pending" : statusSelect.value;
    const cancelling = original?.status === "accepted" && status === "cancelled";
    form.querySelector("[data-email-info]").textContent = cancelling
      ? "Un e-mail d’annulation sera envoyé si une adresse est renseignée."
      : "Aucun e-mail ne sera envoyé automatiquement.";
    overflow = 0;
    if (["rejected", "cancelled"].includes(status)) {
      seatsInput.max = "10000";
      seatsHelp.textContent = "Cette réservation ne bloque aucune place.";
      return;
    }
    if (!Number.isInteger(remainingSeats)) {
      seatsInput.max = "10000";
      seatsHelp.textContent = "Sélectionnez d’abord un événement.";
      return;
    }
    const canOverflow = original?.status === "rejected" && status === "pending";
    seatsInput.max = canOverflow ? "10000" : String(Math.max(1, remainingSeats));
    if (canOverflow && seatsInput.valueAsNumber > available) {
      overflow = seatsInput.valueAsNumber - available;
      seatsHelp.textContent = `Dépassement de capacité de ${overflow} place(s) à confirmer.`;
      return;
    }
    seatsHelp.textContent = remainingSeats
      ? `${remainingSeats} place${remainingSeats > 1 ? "s" : ""} disponible${remainingSeats > 1 ? "s" : ""}.`
      : "Cet événement est complet.";
  }

  const editButtons = [...document.querySelectorAll("[data-edit-reservation]")];
  function openReservation(button, retry = false) {
    original = button ? JSON.parse(button.dataset.fields) : null;
    eventSelect.querySelector("[data-past]")?.remove();
    if (original && ![...eventSelect.options].some(option => option.value === original.eventId)) {
      const option = new Option(original.eventLabel, original.eventId);
      option.dataset.past = "true";
      option.dataset.remainingSeats = original.remaining;
      eventSelect.add(option);
      if (retry && !eventSelect.value) eventSelect.value = original.eventId;
    }
    submit.disabled = eventSelect.options.length < 2;
    statusSelect.replaceChildren();
    statusSelect.disabled = !original || original.status === "pending";
    form.querySelector("[data-status-field]").hidden = statusSelect.disabled;
    if (!statusSelect.disabled) {
      const next = original.status === "accepted" ? "cancelled" : "pending";
      for (const value of [original.status, next]) {
        statusSelect.add(new Option(statusLabels[value], value));
      }
      if (retry && statusSelect.dataset.retry === next) statusSelect.value = next;
    }
    form.action = button ? `/admin/reservations/${button.dataset.editReservation}/modifier` : "/admin/reservations";
    form.querySelector("h2").textContent = button ? "Modifier la réservation" : "Ajouter une réservation";
    form.querySelector("[data-reservation-info]").textContent = button
      ? "Modifiez les informations de la réservation."
      : "Cette réservation sera immédiatement considérée comme confirmée.";
    submit.textContent = button ? "Enregistrer les modifications" : "Ajouter et confirmer";
    if (!retry) {
      form.querySelector('[role="alert"]')?.remove();
      for (const key of ["eventId", "name", "seats", "phone", "email"]) {
        form.elements.namedItem(key).value = original?.[key] ?? (key === "seats" ? 1 : "");
      }
    }
    updateReservationSeatLimit();
    reservationDialog.showModal();
  }
  editButtons.forEach(button => button.addEventListener("click", () => openReservation(button)));
  document.querySelector("[data-open-reservation-dialog]")?.addEventListener("click", () => openReservation());
  reservationDialog.querySelectorAll("[data-close-reservation-dialog]").forEach((button) => {
    button.addEventListener("click", () => reservationDialog.close());
  });
  reservationDialog.addEventListener("click", (event) => {
    if (event.target === reservationDialog) reservationDialog.close();
  });
  eventSelect.addEventListener("change", updateReservationSeatLimit);
  statusSelect.addEventListener("change", updateReservationSeatLimit);
  seatsInput.addEventListener("input", updateReservationSeatLimit);
  form.addEventListener("submit", event => {
    updateReservationSeatLimit();
    form.elements.namedItem("allowOverflow").value = "false";
    if (original?.status === "accepted" && statusSelect.value === "cancelled") {
      const email = form.elements.namedItem("email").value.trim();
      if (!window.confirm("Confirmer l’annulation de la réservation ?" + (email ? ` Un e-mail sera envoyé à ${email}.` : ""))) event.preventDefault();
    }
    if (overflow) {
      if (!window.confirm(`La capacité sera dépassée de ${overflow} place(s). Accepter ce surplus ?`)) event.preventDefault();
      else form.elements.namedItem("allowOverflow").value = "true";
    }
  });
  if (reservationDialog.hasAttribute("data-open")) {
    const id = reservationDialog.dataset.editingId;
    const button = editButtons.find(item => item.dataset.editReservation === id);
    openReservation(button, true);
    if (id && !button) {
      form.querySelector("h2").textContent = "Réservation introuvable";
      form.querySelector("[data-reservation-info]").textContent = "";
      submit.disabled = true;
    }
  }
}

if (reservationFilterGroup) {
  const buttons = [...reservationFilterGroup.querySelectorAll("[data-reservation-filter]")];
  const periods = reservationFilterGroup.querySelector("[data-reservation-periods]");
  const status = document.querySelector("[data-reservation-filter-status]");
  const empty = document.querySelector("[data-reservation-filter-empty]");
  const events = [...document.querySelectorAll("[data-reservation-event]")].map((element) => ({
    element,
    start: Number(element.dataset.start),
    end: Number(element.dataset.end),
    cards: [...element.querySelectorAll("[data-reservation-status]")],
    oldest: Number(element.querySelector('[data-reservation-status="pending"]')?.dataset.created),
  }));
  const requestedStatus = new URLSearchParams(location.search).get("status");
  let selected = buttons.some(button => button.dataset.reservationFilter === requestedStatus) ? requestedStatus : "pending";
  let period = "upcoming";

  function filterReservations(target = null) {
    const pending = selected === "pending";
    periods.hidden = pending;
    const now = Date.now();
    const counts = { pending: 0, accepted: 0, rejected: 0, cancelled: 0 };
    events.sort((a, b) => {
      if (pending) return (a.oldest || Infinity) - (b.oldest || Infinity);
      if ((a.end < now) !== (b.end < now)) return a.end < now ? 1 : -1;
      return a.end < now ? b.start - a.start : a.start - b.start;
    });

    for (const { element, end, cards } of events) {
      const inPeriod = pending || period === "all" || (end < now ? "past" : "upcoming") === period;
      element.hidden = true;
      element.open = false;
      for (const card of cards) {
        const type = card.dataset.reservationStatus;
        if (type === "pending" || inPeriod) counts[type]++;
        card.hidden = !inPeriod || type !== selected;
        if (!card.hidden) element.hidden = false;
      }
      if (!element.hidden) empty.before(element);
    }

    for (const button of buttons) {
      const type = button.dataset.reservationFilter;
      button.setAttribute("aria-pressed", String(type === selected));
      button.querySelector("span").textContent = counts[type];
    }
    for (const button of periods.querySelectorAll("[data-period]")) {
      button.setAttribute("aria-pressed", String(button.dataset.period === period));
    }
    const first = events.find(({ element }) => !element.hidden)?.element;
    if (target?.matches("[data-reservation-event]:not([hidden])")) target.open = true;
    else if (first) first.open = true;
    const count = counts[selected];
    empty.hidden = count > 0;
    const plural = count > 1 ? "s" : "";
    const labels = { accepted: "confirmée", rejected: "refusée", cancelled: "annulée" };
    status.textContent = pending
      ? `${count} demande${plural} à traiter.`
      : `${count} réservation${plural} ${labels[selected]}${plural}.`;
  }

  reservationFilterGroup.addEventListener("click", (event) => {
    const button = event.target.closest("[data-reservation-filter], [data-period]");
    if (!button || button.getAttribute("aria-pressed") === "true") return;
    if (button.dataset.period) period = button.dataset.period;
    else selected = button.dataset.reservationFilter;
    filterReservations();
  });

  filterReservations(document.getElementById(window.location.hash.slice(1)));
}

const checkIn = document.querySelector("[data-checkin]");

if (checkIn) {
  const entries = [...checkIn.querySelectorAll("[data-checkin-entry]")];
  const search = checkIn.querySelector("[data-checkin-search]");
  const searchStatus = checkIn.querySelector("[data-checkin-search-status]");
  const empty = checkIn.querySelector("[data-checkin-empty]");
  const present = checkIn.querySelector("[data-checkin-present]");
  const remaining = checkIn.querySelector("[data-checkin-remaining]");
  const expected = Number(checkIn.dataset.expectedAttendees);

  function updateCheckInTotals() {
    const presentCount = entries.reduce((total, entry) => {
      if (!entry.classList.contains("is-checked-in")) return total;
      return total + Number(entry.querySelector("[data-checkin-count]").value);
    }, 0);
    present.textContent = presentCount;
    remaining.textContent = Math.max(0, expected - presentCount);
  }

  checkIn.addEventListener("input", (event) => {
    if (event.target.matches("[data-checkin-count]")) updateCheckInTotals();
  });

  search.addEventListener("input", () => {
    const query = search.value.trim().toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    let visibleCount = 0;
    entries.forEach((entry) => {
      const searchableValue = entry.dataset.checkinSearchValue.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const visible = searchableValue.includes(query);
      entry.hidden = !visible;
      visibleCount += Number(visible);
    });
    empty.hidden = visibleCount !== 0;
    searchStatus.textContent = `${visibleCount} réservation${visibleCount > 1 ? "s" : ""} trouvée${visibleCount > 1 ? "s" : ""}.`;
  });
}

const richTextEditor = document.querySelector("[data-rich-text-editor]");
let eventDescriptionEditor = null;

if (richTextEditor && window.Quill) {
  const form = richTextEditor.closest("form");
  const input = form.querySelector("[data-rich-text-input]");
  const error = form.querySelector("[data-rich-text-error]");
  const quill = new window.Quill(richTextEditor, {
    theme: "snow",
    formats: ["header", "bold", "italic", "underline", "strike", "blockquote", "list", "link"],
    modules: {
      toolbar: [
        [{ header: [2, 3, false] }],
        ["bold", "italic", "underline", "strike"],
        ["blockquote"],
        [{ list: "ordered" }, { list: "bullet" }],
        ["link"],
        ["clean"],
      ],
    },
  });
  eventDescriptionEditor = quill;

  if (input.value) quill.clipboard.dangerouslyPasteHTML(input.value);

  quill.on("text-change", () => {
    richTextEditor.setAttribute("aria-invalid", "false");
    error.hidden = true;
  });

  form.addEventListener("submit", (event) => {
    const description = quill.getText().trim();
    input.value = typeof quill.getSemanticHTML === "function" ? quill.getSemanticHTML() : quill.root.innerHTML;

    if (description.length >= 20 && description.length <= 5000) return;

    event.preventDefault();
    error.textContent = description.length < 20
      ? "La description doit contenir au moins 20 caractères."
      : "La description ne peut pas dépasser 5 000 caractères.";
    error.hidden = false;
    richTextEditor.setAttribute("aria-invalid", "true");
    quill.focus();
  });
}

const eventAssistant = document.querySelector("[data-event-assistant]");

if (eventAssistant && eventDescriptionEditor) {
  const form = eventAssistant.closest("form");
  const optimizeButton = eventAssistant.querySelector("[data-optimize-event]");
  const applyButton = eventAssistant.querySelector("[data-apply-suggestion]");
  const dismissButton = eventAssistant.querySelector("[data-dismiss-suggestion]");
  const status = eventAssistant.querySelector("[data-optimize-status]");
  const suggestionPanel = eventAssistant.querySelector("[data-event-suggestion]");
  const suggestionTitle = eventAssistant.querySelector("[data-suggestion-title]");
  const suggestionPriceDetails = eventAssistant.querySelector("[data-suggestion-price-details]");
  const suggestionDescription = eventAssistant.querySelector("[data-suggestion-description]");
  let suggestion = null;

  function showStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
    status.hidden = false;
  }

  optimizeButton.addEventListener("click", async () => {
    const descriptionInput = form.querySelector("[data-rich-text-input]");
    descriptionInput.value = typeof eventDescriptionEditor.getSemanticHTML === "function"
      ? eventDescriptionEditor.getSemanticHTML()
      : eventDescriptionEditor.root.innerHTML;
    const formData = new FormData(form);

    optimizeButton.disabled = true;
    optimizeButton.setAttribute("aria-busy", "true");
    suggestionPanel.hidden = true;
    showStatus("Votre contenu est en cours de correction et d’optimisation… Le traitement peut prendre plus d’une minute.");

    try {
      const response = await fetch("/admin/evenements/optimiser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(formData)),
      });
      const result = await response.json();

      if (!response.ok) throw new Error(result.error || "L’optimisation a échoué.");

      suggestion = result;
      suggestionTitle.textContent = result.title;
      suggestionPriceDetails.textContent = result.priceDetails || "Aucune précision tarifaire";
      suggestionDescription.innerHTML = result.descriptionHtml;
      suggestionPanel.hidden = false;
      showStatus("Une suggestion est prête. Vérifiez-la avant de l’appliquer.");
    } catch (error) {
      suggestion = null;
      showStatus(error.message, true);
    } finally {
      optimizeButton.disabled = false;
      optimizeButton.removeAttribute("aria-busy");
    }
  });

  applyButton.addEventListener("click", () => {
    if (!suggestion) return;
    form.elements.title.value = suggestion.title;
    form.elements.priceDetails.value = suggestion.priceDetails;
    eventDescriptionEditor.setContents([]);
    eventDescriptionEditor.clipboard.dangerouslyPasteHTML(suggestion.descriptionHtml);
    suggestionPanel.hidden = true;
    showStatus("La suggestion a été appliquée. Vous pouvez encore la modifier avant l’enregistrement.");
    suggestion = null;
  });

  dismissButton.addEventListener("click", () => {
    suggestion = null;
    suggestionPanel.hidden = true;
    showStatus("Votre texte actuel est conservé.");
  });
}

if (filterGroup) {
  const filterButtons = [...filterGroup.querySelectorAll("[data-review-filter]")];
  const reviews = [...document.querySelectorAll("[data-review-status]")];
  const emptyMessage = document.querySelector("[data-review-filter-empty]");
  const statusMessage = document.querySelector("[data-review-filter-status]");
  const formFilters = [...document.querySelectorAll("[data-review-form-filter]")];
  const allowedFilters = filterButtons.map((button) => button.dataset.reviewFilter);

  function applyFilter(selectedButton, updateUrl = true) {
    const selectedStatus = selectedButton.dataset.reviewFilter;
    let visibleCount = 0;

    filterButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button === selectedButton));
    });

    reviews.forEach((review) => {
      const isVisible = selectedStatus === "all" || review.dataset.reviewStatus === selectedStatus;
      review.hidden = !isVisible;
      visibleCount += Number(isVisible);
    });

    if (emptyMessage) {
      emptyMessage.hidden = visibleCount !== 0 || reviews.length === 0;
    }

    if (statusMessage) {
      statusMessage.textContent = `${visibleCount} avis affiché${visibleCount > 1 ? "s" : ""}.`;
    }

    formFilters.forEach((input) => {
      input.value = selectedStatus;
    });

    if (updateUrl) {
      const url = new URL(window.location.href);
      url.searchParams.set("filter", selectedStatus);
      window.history.replaceState({}, "", url);
    }
  }

  filterGroup.addEventListener("click", (event) => {
    const selectedButton = event.target.closest("[data-review-filter]");

    if (!selectedButton) {
      return;
    }

    applyFilter(selectedButton);
  });

  const requestedFilter = new URLSearchParams(window.location.search).get("filter");
  const initialFilter = allowedFilters.includes(requestedFilter) ? requestedFilter : "all";
  const initialButton = filterButtons.find((button) => button.dataset.reviewFilter === initialFilter);
  applyFilter(initialButton, false);
}

document.addEventListener("submit", (event) => {
  const form = event.target.closest("form[data-confirm]");
  if (form && !window.confirm(form.dataset.confirm)) event.preventDefault();
});
