import { db } from "./client.js";

// Personal language is account metadata, never part of the shared family chart.
export function menuPreference(user) {
  const value = user?.user_metadata?.grove_menu_language;
  return value === "ar" || value === "en" ? value : "auto";
}
export function bindMenu(user, apply) {
  const picker = document.getElementById("menu-language");
  let current = menuPreference(user);
  picker.value = current;
  picker.parentElement.hidden = false;
  picker.onchange = async () => {
    const choice = picker.value;
    picker.disabled = true;
    try {
      const { data, error } = await db.auth.updateUser({
        data: { grove_menu_language: choice },
      });
      if (
        error ||
        data.user?.id !== user.id ||
        menuPreference(data.user) !== choice
      )
        throw Error();
      current = choice;
      apply(choice);
    } catch {
      picker.value = current;
      document.getElementById("menu-error").textContent =
        document.documentElement.lang === "ar"
          ? "تعذّر حفظ لغة القائمة. حاول مجددًا."
          : "Couldn’t save menu language. Try again.";
    } finally {
      picker.disabled = false;
    }
  };
  picker.addEventListener(
    "change",
    () => (document.getElementById("menu-error").textContent = ""),
  );
}
