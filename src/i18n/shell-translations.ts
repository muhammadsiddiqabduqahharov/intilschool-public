import { useLanguage } from "./language-context"
import type { Language } from "./types"

// Strings owned by the application shell (portal chrome, accessibility,
// session protection, home widgets). Page strings stay in translations.ts.
export type ShellTranslations = {
  portalName: string
  portalTagline: string
  secureConnection: string
  tashkentTime: string
  skipToContent: string
  openMenu: string
  mainMenu: string
  home: string
  search: string
  searchPlaceholder: string
  searchEmpty: string
  searchPeople: string
  searchActions: string
  favorites: string
  addFavorite: string
  removeFavorite: string
  collapseSidebar: string
  expandSidebar: string
  accessibility: {
    button: string
    title: string
    description: string
    fontSize: string
    contrast: string
    grayscale: string
    reduceMotion: string
    underlineLinks: string
    readableSpacing: string
    reset: string
  }
  theme: { light: string; dark: string }
  footer: {
    aboutTitle: string
    aboutText: string
    sectionsTitle: string
    securityTitle: string
    securityPoints: [string, string, string]
    legal: string
    rights: string
  }
  idle: {
    title: string
    description: (seconds: number) => string
    stay: string
    logoutNow: string
    loggedOut: string
  }
  login: {
    heading: string
    subheading: string
    authorizedOnly: string
    capsLock: string
    otpLabel: string
    otpHint: string
    trustTitle: string
    trustPoints: [string, string, string]
    help: string
  }
  notifications: {
    title: string
    empty: string
    markAllRead: string
    markRead: string
    allRead: string
    unread: (count: number) => string
    actions: Record<"PENDING_REQUESTS" | "TEMPORARY_PASSWORDS" | "EMPTY_TIMETABLE" | "STUDENTS_WITHOUT_CLASS" | "PENDING_CERTIFICATES" | "EXPIRING_CERTIFICATES", string>
  }
  attention: {
    title: string
    allClear: string
    PENDING_REQUESTS: (count: number) => string
    TEMPORARY_PASSWORDS: (count: number) => string
    EMPTY_TIMETABLE: (count: number) => string
    STUDENTS_WITHOUT_CLASS: (count: number) => string
    PENDING_CERTIFICATES: (count: number) => string
    EXPIRING_CERTIFICATES: (count: number) => string
  }
  activity: { title: string; empty: string; openAudit: string; actions: Record<string, string> }
  dashboard: {
    cabinet: string
    lastMonth: (value: string) => string
    inLesson: (count: number) => string
    time: string
    lessonNow: string
    nextLesson: string
    noLessons: string
    quickActions: string
    classesNow: string
    allClasses: string
    room: string
    now: string
    next: string
    noSchedule: string
    students: string
    newThisMonth: (count: number) => string
    attendance: string
    pendingRequests: string
    waiting: string
    xpMonth: string
    myXp: string
    myClasses: string
    vsLastMonth: string
    noData: string
  }
  quick: {
    createAccount: string
    giveXp: string
    attendance: string
    announcement: string
    backup: string
    timetable: string
    achievements: string
    portfolio: string
    clubs: string
    assessSkills: string
    reviewCertificates: string
    addCertificate: string
  }
}

const uz: ShellTranslations = {
  portalName: "Maktab boshqaruvi yagona portali",
  portalTagline: "Ta’lim muassasalari uchun yopiq axborot va boshqaruv tizimi",
  secureConnection: "Himoyalangan ulanish",
  tashkentTime: "Toshkent vaqti",
  skipToContent: "Asosiy mazmunga o‘tish",
  openMenu: "Menyuni ochish",
  mainMenu: "Asosiy menyu",
  home: "Bosh sahifa",
  search: "Qidirish",
  searchPlaceholder: "O‘quvchi, ustoz, bo‘lim yoki amal…",
  searchEmpty: "Hech narsa topilmadi.",
  searchPeople: "Foydalanuvchilar",
  searchActions: "Tezkor amallar",
  favorites: "Sevimlilar",
  addFavorite: "Sevimlilarga qo‘shish",
  removeFavorite: "Sevimlilardan olib tashlash",
  collapseSidebar: "Menyuni yig‘ish",
  expandSidebar: "Menyuni kengaytirish",
  accessibility: {
    button: "Maxsus imkoniyatlar",
    title: "Maxsus imkoniyatlar",
    description: "Ko‘rish qobiliyati cheklangan foydalanuvchilar uchun sozlamalar. Tanlov shu qurilmada saqlanadi.",
    fontSize: "Shrift o‘lchami",
    contrast: "Yuqori kontrast",
    grayscale: "Oq-qora rejim",
    reduceMotion: "Animatsiyalarni o‘chirish",
    underlineLinks: "Havolalarni tagiga chizish",
    readableSpacing: "Qulay o‘qish oralig‘i",
    reset: "Standart holatga qaytarish",
  },
  theme: { light: "Yorug‘ rejim", dark: "Qorong‘i rejim" },
  footer: {
    aboutTitle: "Tizim haqida",
    aboutText: "INTILSCHOOL — maktab ma’muriyati, o‘qituvchilar va o‘quvchilar uchun yopiq boshqaruv tizimi. Akkauntlarni faqat administrator yaratadi.",
    sectionsTitle: "Asosiy bo‘limlar",
    securityTitle: "Axborot xavfsizligi",
    securityPoints: [
      "Barcha muhim amallar audit jurnaliga yoziladi.",
      "Sessiya faolsizlikda avtomatik yopiladi.",
      "Parolingizni hech kimga bermang — xodimlar uni so‘ramaydi.",
    ],
    legal: "Shaxsiy ma’lumotlar faqat ta’lim jarayoni uchun va vakolatli xodimlar tomonidan qayta ishlanadi.",
    rights: "Barcha huquqlar himoyalangan.",
  },
  idle: {
    title: "Sessiya tugash arafasida",
    description: (seconds) => `Xavfsizlik uchun faolsiz sessiya ${seconds} soniyadan so‘ng yopiladi. Ishni davom ettirasizmi?`,
    stay: "Davom etish",
    logoutNow: "Hozir chiqish",
    loggedOut: "Faolsizlik sababli sessiya xavfsiz yopildi. Qayta kiring.",
  },
  login: {
    heading: "Tizimga kirish",
    subheading: "Administrator bergan login va parol bilan kiring.",
    authorizedOnly: "Faqat vakolatli foydalanuvchilar uchun. Kirish urinishlari qayd etiladi.",
    capsLock: "Caps Lock yoqilgan.",
    otpLabel: "Tasdiqlash kodi",
    otpHint: "Faqat ikki bosqichli himoya yoqilgan administratorlar uchun.",
    trustTitle: "Nega bu tizim xavfsiz",
    trustPoints: [
      "Yopiq tizim: ochiq ro‘yxatdan o‘tish yo‘q.",
      "HttpOnly sessiya, CSRF va qat’iy manba tekshiruvi.",
      "Parol taxminiga urinishlar cheklanadi va jurnalga yoziladi.",
    ],
    help: "Login yoki parolni unutdingizmi? Maktab administratoriga murojaat qiling.",
  },
  notifications: {
    title: "Bildirishnomalar",
    empty: "Yangi bildirishnoma yo‘q.",
    markAllRead: "Hammasini o‘qilgan deb belgilash",
    markRead: "O‘qilgan deb belgilash",
    allRead: "Hammasi o‘qilgan",
    unread: (count) => `${count} ta o‘qilmagan`,
    actions: {
      PENDING_REQUESTS: "Arizalarni ko‘rib chiqish",
      TEMPORARY_PASSWORDS: "Akkauntlarni ko‘rish",
      EMPTY_TIMETABLE: "Jadvalni to‘ldirish",
      STUDENTS_WITHOUT_CLASS: "O‘quvchilarni biriktirish",
      PENDING_CERTIFICATES: "Sertifikatlarni tekshirish",
      EXPIRING_CERTIFICATES: "Muddatlarni ko‘rish",
    },
  },
  attention: {
    title: "Diqqat talab",
    allClear: "Hammasi joyida — hozircha e’tibor talab qiladigan narsa yo‘q.",
    PENDING_REQUESTS: (count) => `${count} ta ariza ko‘rib chiqilishini kutmoqda`,
    TEMPORARY_PASSWORDS: (count) => `${count} ta akkaunt vaqtinchalik parolda`,
    EMPTY_TIMETABLE: (count) => `${count} ta sinfda dars jadvali yo‘q`,
    STUDENTS_WITHOUT_CLASS: (count) => `${count} ta o‘quvchi sinfga biriktirilmagan`,
    PENDING_CERTIFICATES: (count) => `${count} ta sertifikat tekshiruvni kutmoqda`,
    EXPIRING_CERTIFICATES: (count) => `${count} ta sertifikat muddati 60 kunda tugaydi`,
  },
  activity: {
    title: "So‘nggi harakatlar",
    empty: "Hozircha qayd etilgan harakat yo‘q.",
    openAudit: "Audit jurnali",
    actions: {
      XP_AWARDED: "XP berdi", XP_REVOKED: "XPni bekor qildi", USER_CREATED: "akkaunt yaratdi", USER_UPDATED: "akkauntni tahrirladi",
      USER_DELETED: "akkauntni o‘chirdi", PASSWORD_RESET: "parolni tikladi", PASSWORD_CHANGED: "parolini almashtirdi",
      NEWS_CREATED: "e’lon joyladi", NEWS_UPDATED: "e’lonni tahrirladi", TIMETABLE_CREATED: "jadvalga dars qo‘shdi",
      TIMETABLE_UPDATED: "jadvalni o‘zgartirdi", REQUEST_SUBMITTED: "ariza yubordi", REQUEST_REVIEWED: "arizani ko‘rib chiqdi",
      ATTENDANCE_CHANGED: "davomatni belgiladi", LESSON_SUBSTITUTED: "o‘rinbosar tayinladi", BACKUP_CREATED: "backup yaratdi",
      SCHOOL_UPDATED: "maktab ma’lumotlarini yangiladi", MFA_ENABLED: "MFA yoqdi", SESSION_REVOKED: "sessiyani yopdi",
    },
  },
  dashboard: {
    cabinet: "Shaxsiy kabinet",
    lastMonth: (value) => `O‘tgan oy: ${value}`,
    inLesson: (count) => `${count} ta sinf darsda`,
    time: "Vaqt",
    lessonNow: "Hozirgi dars",
    nextLesson: "Keyingisi",
    noLessons: "Bugun uchun dars topilmadi.",
    quickActions: "Tezkor amallar",
    classesNow: "Sinflar hozir",
    allClasses: "To‘liq jadval",
    room: "xona",
    now: "Hozir",
    next: "Keyingi",
    noSchedule: "Jadval yo‘q",
    students: "O‘quvchilar",
    newThisMonth: (count) => `+${count} bu oy`,
    attendance: "Davomat",
    pendingRequests: "Arizalar",
    waiting: "kutmoqda",
    xpMonth: "XP (bu oy)",
    myXp: "Mening XP (bu oy)",
    myClasses: "Sinflarim",
    vsLastMonth: "o‘tgan oyga nisbatan",
    noData: "ma’lumot yo‘q",
  },
  quick: {
    createAccount: "Akkaunt", giveXp: "XP berish", attendance: "Davomat", announcement: "E’lon", backup: "Backup",
    timetable: "Jadval", achievements: "Yutuqlarim", portfolio: "Portfolio", clubs: "To‘garaklar",
    assessSkills: "Ko‘nikma kuzatuvi", reviewCertificates: "Sertifikat tekshiruvi", addCertificate: "Sertifikat qo‘shish",
  },
}

const ru: ShellTranslations = {
  portalName: "Единый портал управления школой",
  portalTagline: "Закрытая информационная система управления для образовательных учреждений",
  secureConnection: "Защищённое соединение",
  tashkentTime: "Время Ташкента",
  skipToContent: "Перейти к основному содержанию",
  openMenu: "Открыть меню",
  mainMenu: "Главное меню",
  home: "Главная",
  search: "Поиск",
  searchPlaceholder: "Ученик, учитель, раздел или действие…",
  searchEmpty: "Ничего не найдено.",
  searchPeople: "Пользователи",
  searchActions: "Быстрые действия",
  favorites: "Избранное",
  addFavorite: "Добавить в избранное",
  removeFavorite: "Убрать из избранного",
  collapseSidebar: "Свернуть меню",
  expandSidebar: "Развернуть меню",
  accessibility: {
    button: "Специальные возможности",
    title: "Специальные возможности",
    description: "Настройки для слабовидящих пользователей. Выбор сохраняется на этом устройстве.",
    fontSize: "Размер шрифта",
    contrast: "Высокий контраст",
    grayscale: "Чёрно-белый режим",
    reduceMotion: "Отключить анимацию",
    underlineLinks: "Подчёркивать ссылки",
    readableSpacing: "Удобные интервалы текста",
    reset: "Сбросить настройки",
  },
  theme: { light: "Светлая тема", dark: "Тёмная тема" },
  footer: {
    aboutTitle: "О системе",
    aboutText: "INTILSCHOOL — закрытая система управления для администрации, учителей и учеников. Учётные записи создаёт только администратор.",
    sectionsTitle: "Основные разделы",
    securityTitle: "Информационная безопасность",
    securityPoints: [
      "Все важные действия записываются в журнал аудита.",
      "Сессия автоматически закрывается при бездействии.",
      "Никому не сообщайте пароль — сотрудники его не запрашивают.",
    ],
    legal: "Персональные данные обрабатываются только в образовательных целях уполномоченными сотрудниками.",
    rights: "Все права защищены.",
  },
  idle: {
    title: "Сессия скоро завершится",
    description: (seconds) => `В целях безопасности неактивная сессия будет закрыта через ${seconds} с. Продолжить работу?`,
    stay: "Продолжить",
    logoutNow: "Выйти сейчас",
    loggedOut: "Сессия безопасно закрыта из-за бездействия. Войдите снова.",
  },
  login: {
    heading: "Вход в систему",
    subheading: "Используйте логин и пароль, выданные администратором.",
    authorizedOnly: "Только для уполномоченных пользователей. Попытки входа регистрируются.",
    capsLock: "Включён Caps Lock.",
    otpLabel: "Код подтверждения",
    otpHint: "Только для администраторов с включённой двухфакторной защитой.",
    trustTitle: "Почему система безопасна",
    trustPoints: [
      "Закрытая система: открытой регистрации нет.",
      "HttpOnly-сессия, CSRF и строгая проверка источника.",
      "Попытки подбора пароля ограничиваются и журналируются.",
    ],
    help: "Забыли логин или пароль? Обратитесь к администратору школы.",
  },
  notifications: {
    title: "Уведомления",
    empty: "Новых уведомлений нет.",
    markAllRead: "Отметить все как прочитанные",
    markRead: "Отметить как прочитанное",
    allRead: "Всё прочитано",
    unread: (count) => `Непрочитанных: ${count}`,
    actions: {
      PENDING_REQUESTS: "Рассмотреть заявки",
      TEMPORARY_PASSWORDS: "Открыть аккаунты",
      EMPTY_TIMETABLE: "Заполнить расписание",
      STUDENTS_WITHOUT_CLASS: "Распределить учеников",
      PENDING_CERTIFICATES: "Проверить сертификаты",
      EXPIRING_CERTIFICATES: "Посмотреть сроки",
    },
  },
  attention: {
    title: "Требует внимания",
    allClear: "Всё в порядке — сейчас ничего не требует внимания.",
    PENDING_REQUESTS: (count) => `Заявок на рассмотрении: ${count}`,
    TEMPORARY_PASSWORDS: (count) => `Аккаунтов с временным паролем: ${count}`,
    EMPTY_TIMETABLE: (count) => `Классов без расписания: ${count}`,
    STUDENTS_WITHOUT_CLASS: (count) => `Учеников без класса: ${count}`,
    PENDING_CERTIFICATES: (count) => `Сертификатов на проверке: ${count}`,
    EXPIRING_CERTIFICATES: (count) => `Сертификатов истекает за 60 дней: ${count}`,
  },
  activity: {
    title: "Последние действия",
    empty: "Действий пока нет.",
    openAudit: "Журнал аудита",
    actions: {
      XP_AWARDED: "начислил XP", XP_REVOKED: "отменил XP", USER_CREATED: "создал аккаунт", USER_UPDATED: "изменил аккаунт",
      USER_DELETED: "удалил аккаунт", PASSWORD_RESET: "сбросил пароль", PASSWORD_CHANGED: "сменил пароль",
      NEWS_CREATED: "опубликовал объявление", NEWS_UPDATED: "изменил объявление", TIMETABLE_CREATED: "добавил урок",
      TIMETABLE_UPDATED: "изменил расписание", REQUEST_SUBMITTED: "отправил заявку", REQUEST_REVIEWED: "рассмотрел заявку",
      ATTENDANCE_CHANGED: "отметил посещаемость", LESSON_SUBSTITUTED: "назначил замену", BACKUP_CREATED: "создал резервную копию",
      SCHOOL_UPDATED: "обновил данные школы", MFA_ENABLED: "включил MFA", SESSION_REVOKED: "закрыл сессию",
    },
  },
  dashboard: {
    cabinet: "Личный кабинет",
    lastMonth: (value) => `Прошлый месяц: ${value}`,
    inLesson: (count) => `Классов на уроке: ${count}`,
    time: "Время",
    lessonNow: "Текущий урок",
    nextLesson: "Следующий",
    noLessons: "На сегодня уроков нет.",
    quickActions: "Быстрые действия",
    classesNow: "Классы сейчас",
    allClasses: "Полное расписание",
    room: "каб.",
    now: "Сейчас",
    next: "Далее",
    noSchedule: "Нет расписания",
    students: "Ученики",
    newThisMonth: (count) => `+${count} за месяц`,
    attendance: "Посещаемость",
    pendingRequests: "Заявки",
    waiting: "ожидают",
    xpMonth: "XP (месяц)",
    myXp: "Мой XP (месяц)",
    myClasses: "Мои классы",
    vsLastMonth: "к прошлому месяцу",
    noData: "нет данных",
  },
  quick: {
    createAccount: "Аккаунт", giveXp: "Начислить XP", attendance: "Посещаемость", announcement: "Объявление", backup: "Резерв",
    timetable: "Расписание", achievements: "Достижения", portfolio: "Портфолио", clubs: "Кружки",
    assessSkills: "Наблюдение навыков", reviewCertificates: "Проверка сертификатов", addCertificate: "Добавить сертификат",
  },
}

const en: ShellTranslations = {
  portalName: "Unified School Management Portal",
  portalTagline: "Closed information and management system for educational institutions",
  secureConnection: "Secure connection",
  tashkentTime: "Tashkent time",
  skipToContent: "Skip to main content",
  openMenu: "Open menu",
  mainMenu: "Main menu",
  home: "Home",
  search: "Search",
  searchPlaceholder: "Student, teacher, section or action…",
  searchEmpty: "Nothing found.",
  searchPeople: "People",
  searchActions: "Quick actions",
  favorites: "Favorites",
  addFavorite: "Add to favorites",
  removeFavorite: "Remove from favorites",
  collapseSidebar: "Collapse menu",
  expandSidebar: "Expand menu",
  accessibility: {
    button: "Accessibility",
    title: "Accessibility",
    description: "Settings for users with low vision. Your choice is stored on this device.",
    fontSize: "Font size",
    contrast: "High contrast",
    grayscale: "Grayscale",
    reduceMotion: "Disable animations",
    underlineLinks: "Underline links",
    readableSpacing: "Comfortable text spacing",
    reset: "Reset to default",
  },
  theme: { light: "Light theme", dark: "Dark theme" },
  footer: {
    aboutTitle: "About the system",
    aboutText: "INTILSCHOOL is a closed management system for school administration, teachers and students. Accounts are created by administrators only.",
    sectionsTitle: "Main sections",
    securityTitle: "Information security",
    securityPoints: [
      "Every sensitive action is written to the audit log.",
      "Idle sessions are closed automatically.",
      "Never share your password — staff will never ask for it.",
    ],
    legal: "Personal data is processed only for educational purposes and only by authorized staff.",
    rights: "All rights reserved.",
  },
  idle: {
    title: "Your session is about to end",
    description: (seconds) => `For your security, this idle session will close in ${seconds} seconds. Continue working?`,
    stay: "Stay signed in",
    logoutNow: "Sign out now",
    loggedOut: "Your session was closed safely due to inactivity. Please sign in again.",
  },
  login: {
    heading: "Sign in",
    subheading: "Use the username and password issued by your administrator.",
    authorizedOnly: "Authorized users only. Sign-in attempts are recorded.",
    capsLock: "Caps Lock is on.",
    otpLabel: "Verification code",
    otpHint: "Only for administrators with two-factor protection enabled.",
    trustTitle: "Why this system is secure",
    trustPoints: [
      "Closed system: there is no public registration.",
      "HttpOnly session, CSRF and strict origin checks.",
      "Password guessing is rate limited and logged.",
    ],
    help: "Forgot your username or password? Contact your school administrator.",
  },
  notifications: {
    title: "Notifications",
    empty: "No new notifications.",
    markAllRead: "Mark all as read",
    markRead: "Mark as read",
    allRead: "All caught up",
    unread: (count) => `${count} unread`,
    actions: {
      PENDING_REQUESTS: "Review requests",
      TEMPORARY_PASSWORDS: "Open accounts",
      EMPTY_TIMETABLE: "Fill in the timetable",
      STUDENTS_WITHOUT_CLASS: "Assign students",
      PENDING_CERTIFICATES: "Review certificates",
      EXPIRING_CERTIFICATES: "View expiry dates",
    },
  },
  attention: {
    title: "Needs attention",
    allClear: "All clear — nothing needs your attention right now.",
    PENDING_REQUESTS: (count) => `${count} requests awaiting review`,
    TEMPORARY_PASSWORDS: (count) => `${count} accounts still on a temporary password`,
    EMPTY_TIMETABLE: (count) => `${count} classes without a timetable`,
    STUDENTS_WITHOUT_CLASS: (count) => `${count} students without a class`,
    PENDING_CERTIFICATES: (count) => `${count} certificates awaiting review`,
    EXPIRING_CERTIFICATES: (count) => `${count} certificates expire within 60 days`,
  },
  activity: {
    title: "Recent activity",
    empty: "No activity recorded yet.",
    openAudit: "Audit log",
    actions: {
      XP_AWARDED: "awarded XP", XP_REVOKED: "revoked XP", USER_CREATED: "created an account", USER_UPDATED: "edited an account",
      USER_DELETED: "deleted an account", PASSWORD_RESET: "reset a password", PASSWORD_CHANGED: "changed their password",
      NEWS_CREATED: "posted an announcement", NEWS_UPDATED: "edited an announcement", TIMETABLE_CREATED: "added a lesson",
      TIMETABLE_UPDATED: "changed the timetable", REQUEST_SUBMITTED: "submitted a request", REQUEST_REVIEWED: "reviewed a request",
      ATTENDANCE_CHANGED: "marked attendance", LESSON_SUBSTITUTED: "assigned a substitute", BACKUP_CREATED: "created a backup",
      SCHOOL_UPDATED: "updated school details", MFA_ENABLED: "enabled MFA", SESSION_REVOKED: "closed a session",
    },
  },
  dashboard: {
    cabinet: "Personal account",
    lastMonth: (value) => `Last month: ${value}`,
    inLesson: (count) => `${count} classes in session`,
    time: "Time",
    lessonNow: "Current lesson",
    nextLesson: "Next",
    noLessons: "No lessons found for today.",
    quickActions: "Quick actions",
    classesNow: "Classes right now",
    allClasses: "Full timetable",
    room: "room",
    now: "Now",
    next: "Next",
    noSchedule: "No timetable",
    students: "Students",
    newThisMonth: (count) => `+${count} this month`,
    attendance: "Attendance",
    pendingRequests: "Requests",
    waiting: "waiting",
    xpMonth: "XP (this month)",
    myXp: "My XP (this month)",
    myClasses: "My classes",
    vsLastMonth: "vs last month",
    noData: "no data",
  },
  quick: {
    createAccount: "Account", giveXp: "Award XP", attendance: "Attendance", announcement: "Announce", backup: "Backup",
    timetable: "Timetable", achievements: "Achievements", portfolio: "Portfolio", clubs: "Clubs",
    assessSkills: "Observe skills", reviewCertificates: "Review certificates", addCertificate: "Add certificate",
  },
}

const kaa: ShellTranslations = {
  portalName: "Mektepti basqarıwdıń birden-bir portalı",
  portalTagline: "Bilimlendiriw mákemeleri ushın jabıq informaciya hám basqarıw sisteması",
  secureConnection: "Qorǵalǵan baylanıs",
  tashkentTime: "Tashkent waqtı",
  skipToContent: "Tiykarǵı mazmunǵa ótiw",
  openMenu: "Menyudı ashıw",
  mainMenu: "Tiykarǵı menyu",
  home: "Bas bet",
  search: "Izlew",
  searchPlaceholder: "Oqıwshı, muǵallim, bólim yamasa ámel…",
  searchEmpty: "Hesh nárse tabılmadı.",
  searchPeople: "Paydalanıwshılar",
  searchActions: "Tezkor ámeller",
  favorites: "Tańlanǵanlar",
  addFavorite: "Tańlanǵanlarǵa qosıw",
  removeFavorite: "Tańlanǵanlardan alıp taslaw",
  collapseSidebar: "Menyudı jıynaw",
  expandSidebar: "Menyudı keńeytiw",
  accessibility: {
    button: "Arnawlı múmkinshilikler",
    title: "Arnawlı múmkinshilikler",
    description: "Kóriw qábileti sheklengen paydalanıwshılar ushın sazlawlar. Tańlaw usı qurılmada saqlanadı.",
    fontSize: "Shrift ólshemi",
    contrast: "Joqarı kontrast",
    grayscale: "Aq-qara rejim",
    reduceMotion: "Animaciyalardı óshiriw",
    underlineLinks: "Silteme astın sızıw",
    readableSpacing: "Qolaylı oqıw aralıǵı",
    reset: "Standart jaǵdayǵa qaytarıw",
  },
  theme: { light: "Jarıq rejim", dark: "Qarańǵı rejim" },
  footer: {
    aboutTitle: "Sistema haqqında",
    aboutText: "INTILSCHOOL — mektep basshılıǵı, muǵallimler hám oqıwshılar ushın jabıq basqarıw sisteması. Akkauntlardı tek administrator jaratadı.",
    sectionsTitle: "Tiykarǵı bólimler",
    securityTitle: "Informaciya qáwipsizligi",
    securityPoints: [
      "Barlıq áhmiyetli ámeller audit jurnalına jazıladı.",
      "Sessiya háreketsizlikte avtomatik jabıladı.",
      "Parolıńızdı hesh kimge bermeń — xızmetkerler onı soramaydı.",
    ],
    legal: "Jeke maǵlıwmatlar tek bilimlendiriw maqsetinde hám wákiletli xızmetkerler tárepinen qayta islenedi.",
    rights: "Barlıq huqıqlar qorǵalǵan.",
  },
  idle: {
    title: "Sessiya tamamlanıwǵa jaqın",
    description: (seconds) => `Qáwipsizlik ushın háreketsiz sessiya ${seconds} sekundtan soń jabıladı. Jumıstı dawam etesiz be?`,
    stay: "Dawam etiw",
    logoutNow: "Házir shıǵıw",
    loggedOut: "Háreketsizlik sebepli sessiya qáwipsiz jabıldı. Qayta kiriń.",
  },
  login: {
    heading: "Sistemaǵa kiriw",
    subheading: "Administrator bergen login hám parol menen kiriń.",
    authorizedOnly: "Tek wákiletli paydalanıwshılar ushın. Kiriw urınıwları dizimge alınadı.",
    capsLock: "Caps Lock qosılǵan.",
    otpLabel: "Tastıyıqlaw kodı",
    otpHint: "Tek eki basqıshlı qorǵaw qosılǵan administratorlar ushın.",
    trustTitle: "Bul sistema nege qáwipsiz",
    trustPoints: [
      "Jabıq sistema: ashıq dizimnen ótiw joq.",
      "HttpOnly sessiya, CSRF hám qatań derek tekseriwi.",
      "Parol tabıw urınıwları sheklenedi hám jurnalǵa jazıladı.",
    ],
    help: "Login yamasa paroldı umıttıńız ba? Mektep administratorına murájaat etiń.",
  },
  notifications: {
    title: "Xabarlamalar",
    empty: "Jańa xabarlama joq.",
    markAllRead: "Hámmesin oqılǵan dep belgilew",
    markRead: "Oqılǵan dep belgilew",
    allRead: "Hámmesi oqılǵan",
    unread: (count) => `${count} oqılmaǵan`,
    actions: {
      PENDING_REQUESTS: "Arzalardı kórip shıǵıw",
      TEMPORARY_PASSWORDS: "Akkauntlardı kóriw",
      EMPTY_TIMETABLE: "Kesteni toltırıw",
      STUDENTS_WITHOUT_CLASS: "Oqıwshılardı biriktiriw",
      PENDING_CERTIFICATES: "Sertifikatlardı tekseriw",
      EXPIRING_CERTIFICATES: "Múddetlerdi kóriw",
    },
  },
  attention: {
    title: "Itibar talap etedi",
    allClear: "Hámmesi jayında — házirshe itibar talap etetuǵın nárse joq.",
    PENDING_REQUESTS: (count) => `${count} arza kórip shıǵılıwın kútpekte`,
    TEMPORARY_PASSWORDS: (count) => `${count} akkaunt waqıtsha parolda`,
    EMPTY_TIMETABLE: (count) => `${count} klasta sabaq kestesi joq`,
    STUDENTS_WITHOUT_CLASS: (count) => `${count} oqıwshı klasqa biriktirilmegen`,
    PENDING_CERTIFICATES: (count) => `${count} sertifikat tekseriwdi kútpekte`,
    EXPIRING_CERTIFICATES: (count) => `${count} sertifikattıń múddeti 60 kúnde tamamlanadı`,
  },
  activity: {
    title: "Sońǵı háreketler",
    empty: "Házirshe dizimge alınǵan háreket joq.",
    openAudit: "Audit jurnalı",
    actions: {
      XP_AWARDED: "XP berdi", XP_REVOKED: "XP ni biykar etti", USER_CREATED: "akkaunt jarattı", USER_UPDATED: "akkauntti ózgertti",
      USER_DELETED: "akkauntti óshirdi", PASSWORD_RESET: "paroldı tikledi", PASSWORD_CHANGED: "parolın almastırdı",
      NEWS_CREATED: "daǵaza jarıyaladı", NEWS_UPDATED: "daǵazanı ózgertti", TIMETABLE_CREATED: "kestege sabaq qostı",
      TIMETABLE_UPDATED: "kesteni ózgertti", REQUEST_SUBMITTED: "arza jiberdi", REQUEST_REVIEWED: "arzanı kórip shıqtı",
      ATTENDANCE_CHANGED: "qatnasıqtı belgiledi", LESSON_SUBSTITUTED: "orınbasar tayınladı", BACKUP_CREATED: "backup jarattı",
      SCHOOL_UPDATED: "mektep maǵlıwmatların jańaladı", MFA_ENABLED: "MFA qostı", SESSION_REVOKED: "sessiyanı japtı",
    },
  },
  dashboard: {
    cabinet: "Jeke kabinet",
    lastMonth: (value) => `Ótken ay: ${value}`,
    inLesson: (count) => `${count} klas sabaqta`,
    time: "Waqıt",
    lessonNow: "Házirgi sabaq",
    nextLesson: "Keyingisi",
    noLessons: "Búgin ushın sabaq tabılmadı.",
    quickActions: "Tezkor ámeller",
    classesNow: "Klaslar házir",
    allClasses: "Tolıq keste",
    room: "xana",
    now: "Házir",
    next: "Keyingi",
    noSchedule: "Keste joq",
    students: "Oqıwshılar",
    newThisMonth: (count) => `+${count} usı ayda`,
    attendance: "Qatnasıq",
    pendingRequests: "Arzalar",
    waiting: "kútpekte",
    xpMonth: "XP (usı ay)",
    myXp: "Meniń XP (usı ay)",
    myClasses: "Klaslarım",
    vsLastMonth: "ótken ayǵa salıstırǵanda",
    noData: "maǵlıwmat joq",
  },
  quick: {
    createAccount: "Akkaunt", giveXp: "XP beriw", attendance: "Qatnasıq", announcement: "Daǵaza", backup: "Backup",
    timetable: "Keste", achievements: "Jetiskenliklerim", portfolio: "Portfolio", clubs: "Túgerekler",
    assessSkills: "Kónlikpe baqlawı", reviewCertificates: "Sertifikat tekseriwi", addCertificate: "Sertifikat qosıw",
  },
}

export const shellTranslations: Record<Language, ShellTranslations> = { uz, ru, en, kaa }

export function useShellTranslation() {
  const { language } = useLanguage()
  return shellTranslations[language] ?? uz
}
