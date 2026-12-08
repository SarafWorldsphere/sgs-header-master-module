export async function translateActiveTab({
  activeTab,
  language,
  bulkTranslate,

  originalTeachers,
  setTeachers,

  originalNotifications,
  setNotifications,

  originalFunctionsData,
  setFunctionsData,
}) {

  // ================= ENGLISH =================
  if (language === "English") {

    if (activeTab === "teachers")
      return setTeachers(originalTeachers);

    if (activeTab === "notifications")
      return setNotifications(originalNotifications);

    if (activeTab === "functions")
      return setFunctionsData(originalFunctionsData);

    return;
  }

  try {

    // ================= TEACHERS =================
    if (activeTab === "teachers" && originalTeachers.length > 0) {

      let data = await bulkTranslate(
        originalTeachers,
        "full_name",
        language
      );

      data = await bulkTranslate(
        data,
        "subject_name",
        language
      );

      setTeachers(data);
      return;
    }

    // ================= NOTIFICATIONS =================
    if (activeTab === "notifications" && originalNotifications.length > 0) {

      let data = await bulkTranslate(
        originalNotifications,
        "notice_title",
        language
      );

      data = await bulkTranslate(
        data,
        "notice_text",
        language
      );

      setNotifications(data);
      return;
    }

    // ================= FUNCTIONS =================
    if (activeTab === "functions" && originalFunctionsData.length > 0) {

      let data = await bulkTranslate(
        originalFunctionsData,
        "function_name",
        language
      );

      data = await bulkTranslate(
        data,
        "description",
        language
      );

      setFunctionsData(data);
      return;
    }

  } catch (error) {

    console.error("Translation Error:", error);

  }
}