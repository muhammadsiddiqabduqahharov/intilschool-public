# IntilSchool

IntilSchool rasmiy saytining ommaga chiqarish uchun tayyorlangan kod nusxasi.

## Texnologiyalar
React, TypeScript, Vite, Tailwind CSS, Node.js va PostgreSQL.

## Mahalliy ishga tushirish
Node.js versiyasi `package.json` dagi `engines` talabiga mos bo‘lsin.

```sh
npm ci
cp .env.example .env
```

`.env` ichida faqat o‘zingizning lokal PostgreSQL bazangiz va yangi maxfiy kalitlaringizni sozlang. Migratsiyalar bo‘sh lokal bazaga qo‘llanadi:

```sh
npm run db:migrate
npm run dev:pg
```

`.env` ni ishlatayotgan buyruqqa mos ravishda muhitga yuklang; migratsiya skripti DATABASE_URL muhit o‘zgaruvchisini talab qiladi.

Sun’iy ma’lumotli demo: `npm run dev:demo`. Demo faqat mahalliy sinov uchun; undagi test parollarini productionda ishlatmang.

## Tekshiruv va build
```sh
npm run lint
npm test
npm run build
npm run build:server
```

## Public nusxa chegaralari
Haqiqiy baza, o‘quvchilar va xodimlar ro‘yxatlari, server sozlamalari, `.env`, kalitlar, yuklangan fayllar, eski Git tarixi, backup va shaxsiy import skriptlari kiritilmagan. Bazadagi haqiqiy sayt kontenti bu repozitoriy bilan tarqatilmaydi.

SQL migratsiyalari sxema va umumiy boshlang‘ich ma’lumotlardan iborat; ular production baza eksporti emas. Test/demo ma’lumotlari sun’iy.

Productionga joylashdan avval o‘z muhit sozlamalaringiz va xavfsizlik talablaringizni tekshiring. Ushbu nashr kodda zaiflik yo‘qligi haqidagi kafolat emas.
