importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
firebase.initializeApp({
  apiKey: "AIzaSyA7WsLevUczsIiG3j3vHdGBTahyvbqcaFo",
  authDomain: "maharaja-sayajirao-university.firebaseapp.com",
  projectId: "maharaja-sayajirao-university",
  storageBucket: "maharaja-sayajirao-university.firebasestorage.app",
  messagingSenderId: "91043914260",
  appId: "1:91043914260:web:6418feb4aa71cd66173d01",
  measurementId: "G-S0F5WCMHYC"
});
const messaging=firebase.messaging();
messaging.onBackgroundMessage(payload=>{
  const title=payload.notification?.title||"MSU SmartClass Attendance";
  const options={
    body:payload.notification?.body||"You have a new update.",
    icon:"./favicon.ico",
    badge:"./favicon.ico",
    data:{url:payload.fcmOptions?.link||"./student.html"}
  };
  self.registration.showNotification(title,options);
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const url=event.notification.data?.url||"./student.html";
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(list=>{
    for(const client of list){if("focus" in client){client.navigate(url);return client.focus();}}
    return clients.openWindow(url);
  }));
});
