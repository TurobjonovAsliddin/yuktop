// O'zbekiston viloyatlari va tumanlari (shahar va tumanlar birga)
window.UZ_REGIONS = {
  "Toshkent shahri": [
    "Bektemir", "Chilonzor", "Mirobod", "Mirzo Ulug‘bek", "Olmazor", "Sergeli",
    "Shayxontohur", "Uchtepa", "Yakkasaroy", "Yangihayot", "Yashnobod", "Yunusobod"
  ],
  "Toshkent viloyati": [
    "Angren", "Bekobod", "Bo‘ka", "Bo‘stonliq", "Chinoz", "Chirchiq", "Ohangaron",
    "Olmaliq", "Nurafshon", "Oqqo‘rg‘on", "Parkent", "Piskent", "Qibray",
    "Quyi Chirchiq", "Toshkent tumani", "Yangiyo‘l", "Yuqori Chirchiq",
    "Zangiota", "O‘rta Chirchiq"
  ],
  "Farg‘ona": [
    "Bag‘dod", "Beshariq", "Buvayda", "Dang‘ara", "Farg‘ona shahri", "Farg‘ona tumani",
    "Furqat", "Marg‘ilon", "Oltiariq", "Qo‘qon", "Qo‘shtepa", "Quva", "Quvasoy",
    "Rishton", "So‘x", "Toshloq", "Uchko‘prik", "O‘zbekiston", "Yozyovon"
  ],
  "Andijon": [
    "Andijon shahri", "Andijon tumani", "Asaka", "Baliqchi", "Bo‘ston", "Buloqboshi",
    "Izboskan", "Jalaquduq", "Xonobod", "Xo‘jaobod", "Qo‘rg‘ontepa", "Marhamat",
    "Oltinko‘l", "Paxtaobod", "Shahrixon", "Ulug‘nor"
  ],
  "Namangan": [
    "Namangan shahri", "Namangan tumani", "Chortoq", "Chust", "Davlatobod", "Kosonsoy",
    "Mingbuloq", "Norin", "Pop", "To‘raqo‘rg‘on", "Uchqo‘rg‘on", "Uychi", "Yangiqo‘rg‘on"
  ],
  "Samarqand": [
    "Samarqand shahri", "Samarqand tumani", "Bulung‘ur", "Ishtixon", "Jomboy",
    "Kattaqo‘rg‘on", "Narpay", "Nurobod", "Oqdaryo", "Pastdarg‘om", "Paxtachi",
    "Payariq", "Qo‘shrabot", "Toyloq", "Urgut"
  ],
  "Buxoro": [
    "Buxoro shahri", "Buxoro tumani", "G‘ijduvon", "Jondor", "Kogon", "Olot", "Peshku",
    "Qorako‘l", "Qorovulbozor", "Romitan", "Shofirkon", "Vobkent"
  ],
  "Navoiy": [
    "Navoiy shahri", "Zarafshon", "Karmana", "Konimex", "Navbahor", "Nurota",
    "Qiziltepa", "Tomdi", "Uchquduq", "Xatirchi"
  ],
  "Qashqadaryo": [
    "Qarshi shahri", "Qarshi tumani", "Chiroqchi", "Dehqonobod", "G‘uzor", "Kasbi",
    "Kitob", "Koson", "Mirishkor", "Muborak", "Nishon", "Qamashi", "Shahrisabz", "Yakkabog‘"
  ],
  "Surxondaryo": [
    "Termiz shahri", "Termiz tumani", "Angor", "Bandixon", "Boysun", "Denov",
    "Jarqo‘rg‘on", "Muzrabot", "Oltinsoy", "Qiziriq", "Qumqo‘rg‘on", "Sariosiyo",
    "Sherobod", "Sho‘rchi", "Uzun"
  ],
  "Jizzax": [
    "Jizzax shahri", "Arnasoy", "Baxmal", "Do‘stlik", "Forish", "G‘allaorol",
    "Mirzacho‘l", "Paxtakor", "Sharof Rashidov", "Yangiobod", "Zafarobod", "Zarbdor", "Zomin"
  ],
  "Sirdaryo": [
    "Guliston shahri", "Guliston tumani", "Yangiyer", "Shirin", "Boyovut", "Mirzaobod",
    "Oqoltin", "Sardoba", "Sayxunobod", "Sirdaryo tumani", "Xovos"
  ],
  "Xorazm": [
    "Urganch shahri", "Urganch tumani", "Bog‘ot", "Gurlan", "Hazorasp", "Xiva",
    "Xonqa", "Qo‘shko‘pir", "Shovot", "Tuproqqala", "Yangiariq", "Yangibozor"
  ],
  "Qoraqalpog‘iston": [
    "Nukus shahri", "Nukus tumani", "Amudaryo", "Beruniy", "Bo‘zatov", "Chimboy",
    "Ellikqala", "Kegeyli", "Mo‘ynoq", "Qanliko‘l", "Qo‘ng‘irot", "Qorao‘zak",
    "Shumanay", "Taxiatosh", "Taxtako‘pir", "To‘rtko‘l", "Xo‘jayli"
  ]
};

// Yordamchi funksiyalar
window.fillRegionSelect = function (selectEl, placeholder) {
  selectEl.innerHTML =
    '<option value="">' + (placeholder || "Viloyatni tanlang") + "</option>" +
    Object.keys(window.UZ_REGIONS)
      .map(function (r) { return '<option value="' + r + '">' + r + "</option>"; })
      .join("");
};

window.fillDistrictSelect = function (selectEl, region, placeholder) {
  var list = window.UZ_REGIONS[region] || [];
  selectEl.disabled = !list.length;
  selectEl.innerHTML =
    '<option value="">' + (placeholder || "Tuman/shaharni tanlang") + "</option>" +
    list.map(function (d) { return '<option value="' + d + '">' + d + "</option>"; }).join("");
};

// Joylashuvni olish (Telegram LocationManager, bo'lmasa brauzer geolokatsiyasi)
window.getMyLocation = function () {
  return new Promise(function (resolve, reject) {
    var tg = window.Telegram && window.Telegram.WebApp;
    var lm = tg && tg.LocationManager;

    function viaBrowser() {
      if (!navigator.geolocation) return reject(new Error("Joylashuv qo‘llab-quvvatlanmaydi"));
      navigator.geolocation.getCurrentPosition(
        function (p) { resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
        function () { reject(new Error("Joylashuvga ruxsat berilmadi")); },
        { enableHighAccuracy: true, timeout: 15000 }
      );
    }

    if (!lm) return viaBrowser();
    lm.init(function () {
      if (!lm.isInited) return viaBrowser();
      lm.getLocation(function (loc) {
        if (loc && typeof loc.latitude === "number") {
          resolve({ lat: loc.latitude, lng: loc.longitude });
        } else {
          reject(new Error("Joylashuvga ruxsat berilmadi"));
        }
      });
    });
  });
};

// Xaritada ochish havolasi
window.mapLink = function (lat, lng) {
  return "https://www.google.com/maps?q=" + lat + "," + lng;
};
