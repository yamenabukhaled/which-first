// Tidies the assistant's settings, which the runtime builds in one long column.
//
// It keeps the four things everyone needs in view and moves the rest into two closed parts:
// "Need a key?" and the runtime's own "Advanced settings". The runtime's elements are moved,
// never copied or replaced, so their ids, values and behavior stay the runtime's.
import { AssistantDrawer } from "./assistant-drawer.js";
import { el } from "./dom.js";

const PASTE_FIRST = "Paste your API key, then select Save and start.";
const OTHER = "other";
// Models to use in place of the runtime's own suggestion, by provider name. The runtime
// suggests an older Claude model that costs far more.
const MODELS = { Anthropic: "claude-haiku-5-5" };
const find = (selector) => document.querySelector(selector);

export class AssistantSetup {
  static start() {
    for (const button of document.querySelectorAll("#prompts button")) {
      button.addEventListener("click", () => AssistantDrawer.ask(button.textContent));
    }
    // site.js sends this once the runtime has filled the panel.
    document.addEventListener("assistant-ready", (event) => AssistantSetup.arrange(event.detail.needsKey));
  }

  static arrange(needsKey) {
    const setupMessage = find(".ns-llmbadge.error")?.title || "";
    // The runtime opens the settings when there is no key. Leave them open only if it has
    // something else to say there, such as a sign-in that failed.
    const failed = find("#ns-profile-hint.warn") && find("#ns-profile-hint").textContent !== setupMessage;
    find("details.ns-settings").open = Boolean(failed);
    find("#behind").open = !needsKey;

    const body = find(".ns-settings-body");
    const key = find("#ns-key").closest("label");
    find(".ns-settings-advanced-body").prepend(find("#ns-profile").closest("label"));
    key.before(AssistantSetup.providerField());
    key.after(el("p", "Your key is saved only in this browser and sent only to your provider.", { className: "ns-hint" }));
    find(".ns-start-actions").after(find("#ns-profile-hint"));
    body.insertBefore(AssistantSetup.keyHelp(body), find(".ns-settings-advanced"));

    if (needsKey) AssistantSetup.shorten(setupMessage);
    else {
      find("#setup-title").textContent = "AI model settings";
      find("#setup-detail").textContent = find("#ns-in-use").textContent;
    }
    AssistantDrawer.restoreQuestion();
  }

  /** "Need a key?": the runtime's explanation, its provider links and its sign-in buttons. */
  static keyHelp(body) {
    const connect = [...document.querySelectorAll("[id^='ns-connect-']")];
    for (const button of connect) button.classList.add("ghost");
    const hints = [...body.querySelectorAll(":scope > .ns-hint:not(#ns-profile-hint)")].filter((hint) => hint.tagName === "DIV");
    return el("details", "", { className: "key-help" }, [
      el("summary", "Need a key?"),
      el("div", "", { className: "key-help-body" }, [
        find(".ns-key-help"),
        ...(connect.length ? [el("strong", "Or sign in, with nothing to copy"), el("div", "", { className: "connect" }, connect), ...hints] : []),
        el("p", "Your provider receives your messages and this page's data. An office receives something only when you approve it.", { className: "ns-hint" }),
      ]),
    ]);
  }

  /**
   * A list of the providers the runtime offers as links. Choosing one presses that link
   * without following it, so the runtime itself fills in the address and the model.
   * MODELS can then replace that model. It never touches a saved or typed one.
   */
  static providerField() {
    const links = [...document.querySelectorAll("[data-ns-provider]")];
    const first = el("option", "Detect from my key", { value: "", disabled: true, hidden: true });
    const select = el("select", "", { id: "provider" }, [
      first,
      ...links.map((link) => el("option", link.dataset.nsProvider, { value: link.dataset.nsProvider })),
      el("option", "Another provider or my own server", { value: OTHER }),
    ]);
    /** Show the provider whose address is in the form, however it got there. */
    const refresh = () => {
      const match = links.find((link) => link.dataset.router === find("#ns-router").value.trim());
      if (match) select.value = match.dataset.nsProvider;
      else if (select.value !== OTHER) select.value = "";
    };
    /** Fill in our model for a provider just chosen, and say which model it will be. */
    const suggestModel = (nextStep) => {
      const model = find("#ns-model");
      model.value = MODELS[select.value] ?? model.value;
      find("#ns-profile-hint").textContent = `${select.value} will use ${model.value}. You can change it in Advanced settings. ${nextStep}`;
    };
    select.addEventListener("change", () => {
      if (select.value === OTHER) {
        find(".ns-settings-advanced").open = true;
        find("#ns-router").focus();
        return;
      }
      const click = new MouseEvent("click", { bubbles: true, cancelable: true });
      const link = links.find((item) => item.dataset.nsProvider === select.value);
      link.addEventListener("click", (event) => event.preventDefault(), { once: true });
      link.dispatchEvent(click);
    });
    find("#ns-key").addEventListener("input", () => {
      // The runtime knows some providers by their key, and has just filled in the form.
      const before = select.value;
      refresh();
      if (select.value !== before && select.value && select.value !== OTHER) suggestModel("Now select Save and start.");
    });
    find("#ns-router").addEventListener("input", refresh);
    find("#ns-profile").addEventListener("change", refresh);
    for (const link of links) {
      link.addEventListener("click", () => {
        refresh();
        suggestModel("Paste its key above.");
      });
    }
    refresh();
    return el("label", "Provider ", {}, [select]);
  }

  /** Say the runtime's long setup message in a few words, wherever it shows it. */
  static shorten(message) {
    if (!message) return;
    const hint = find("#ns-profile-hint");
    const chat = find("#ns-msgs");
    const check = () => {
      if (hint.textContent === message) {
        // Before the visitor does anything, the form explains itself.
        hint.textContent = find("details.ns-settings").open ? PASTE_FIRST : "";
      }
      for (const bubble of chat.querySelectorAll(".ns-msg.bot")) {
        if (bubble.textContent.includes(message)) bubble.textContent = bubble.textContent.replace(message, "Connect an AI model below, then I can answer.");
      }
    };
    const observer = new MutationObserver(check);
    for (const box of [hint, chat]) observer.observe(box, { childList: true });
    check();
  }
}
