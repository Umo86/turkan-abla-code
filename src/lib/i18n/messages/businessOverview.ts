/**
 * The business Overview (r52, 6 Dec 2026): today, takings, the month
 * comparison, the slim plan line and the "only what is left" set-up block.
 *
 * Covers src/components/DashboardOverview.tsx, OverviewSalesChart.tsx,
 * UpgradeBanner.tsx (the one-line plan box) and the new parts of
 * business-onboarding/SetupChecklist.tsx. Older overview keys stay in
 * dashboard.ts.
 *
 * Words: "bookings" everywhere (TR "randevu"), never "appointments". Turkish
 * in the "siz" form, "çevrimiçi" (never "online"), plan names via {plan}.
 */

import type { Messages, TrOf } from "../t.ts";

const en = {
  // ---- Today
  "today.title": "Today",
  "today.count": { one: "1 booking", other: "{count} bookings" },
  "today.expected": "Expected today",
  "today.next": "Next",
  "today.nextWith": "{service} with {staff}",
  "today.later": "Later today",
  "today.done": "Today’s bookings are all done.",
  "today.empty": "No bookings today.",
  "today.emptyNotLive": "No bookings today. Customers can book once your page is live.",
  "today.copyLink": "Copy your booking link",
  "today.copied": "Link copied",
  "today.openCalendar": "Open calendar",
  "today.view": "View",
  "today.markDone": "Mark done",
  "today.list": "Today’s bookings",
  "today.loadingBookings": "Loading today’s bookings…",

  "today.now": "Now",
  "modal.title": "Booking details",
  "modal.price": "Price",

  // ---- Takings
  "money.title": "Takings",
  "money.today": "Today",
  "money.week": "This week",
  "money.month": "This month",
  "money.split": "{earned} earned so far · {booked} still booked",
  "money.earned": "{amount} earned so far",
  "money.booked": "{amount} still booked",
  "money.shop": "Includes {amount} from your shop",
  "money.help": "Earned: completed bookings and fees you were paid. Still booked: bookings not done yet. Cancelled bookings are not counted.",
  "money.none": "No takings yet this month. Your figures will show here as bookings come in.",
  "money.loadFailed": "Your takings could not be loaded.",
  "money.retry": "Try again",
  "money.loading": "Loading your takings…",

  // ---- Month comparison
  "compare.title": "This month vs last month",
  "compare.notEnough": "We’ll compare months once you have a full month of bookings.",
  "compare.thisMonth": "This month (expected)",
  "compare.lastMonth": "Last month",
  "compare.up": "{amount} more than last month",
  "compare.down": "{amount} less than last month",
  "compare.same": "The same as last month",
  "compare.noLast": "No takings last month",
  "compare.pace": { one: "So far: {this} on day 1, against {last} on the same day last month.", other: "So far: {this} in the first {count} days, against {last} in the same days last month." },
  "compare.chartTitle": "Last 6 months",
  "compare.chartLabel": "Takings for each of the last 6 months. The current month is so far.",
  "compare.soFar": "so far",

  // ---- More (simplified older blocks)
  "more.comingUp": "Coming up",
  "more.calendar": "Open calendar",
  "more.top": "Last 30 days",
  "more.topServices": "Top services",
  "more.topTeam": "Busiest team member",
  "more.reminder": "Send reminder",

  // ---- Plan line (Bronze only)
  "plan.line": "{plan} plan · {used} of {limit} bookings used this month",
  "plan.lineNoLimit": "{plan} plan",
  "plan.teamSolo": "Just you ({limit} people allowed)",
  "plan.team": { one: "You + 1 team member ({limit} people allowed)", other: "You + {count} team members ({limit} people allowed)" },
  "plan.allUsed": "All {limit} free bookings are used this month. Customers can’t book until next month.",
  "plan.cta": "See plans",

  // ---- Set-up block
  "setup.progress": "{done} of {total} done",
  "setup.progressLabel": "Set-up progress",
  "setup.next": "Next",
  "setup.start": "Start",
  "setup.alsoToDo": "Also to do",
  "setup.goLiveTitle": "Ready to go live",
  "setup.goLiveBody": "Everything needed is done. Go live to make your page public.",
  "setup.saved": "Saved.",
  "setup.savedNext": "Saved. Next: {item}.",
  "setup.savedReady": "Saved. You’re ready to go live.",
  "setup.more": { one: "More ways to improve your page (1)", other: "More ways to improve your page ({count})" },
  "setup.backTitle": "Setting up your page",
  "setup.back": "Back to set-up",
};

const tr: TrOf<typeof en> = {
  "today.title": "Bugün",
  "today.count": { one: "1 randevu", other: "{count} randevu" },
  "today.expected": "Bugün beklenen",
  "today.next": "Sıradaki",
  "today.nextWith": "{service} · {staff}",
  "today.later": "Bugün daha sonra",
  "today.done": "Bugünkü randevuların hepsi tamamlandı.",
  "today.empty": "Bugün randevu yok.",
  "today.emptyNotLive": "Bugün randevu yok. Sayfanız yayına girince müşteriler randevu alabilir.",
  "today.copyLink": "Randevu bağlantınızı kopyalayın",
  "today.copied": "Bağlantı kopyalandı",
  "today.openCalendar": "Takvimi aç",
  "today.view": "Görüntüle",
  "today.markDone": "Tamamlandı",
  "today.list": "Bugünkü randevular",
  "today.loadingBookings": "Bugünkü randevular yükleniyor…",

  "today.now": "Şimdi",
  "modal.title": "Randevu ayrıntıları",
  "modal.price": "Ücret",

  "money.title": "Kazanç",
  "money.today": "Bugün",
  "money.week": "Bu hafta",
  "money.month": "Bu ay",
  "money.split": "{earned} kazanıldı · {booked} randevuda bekliyor",
  "money.earned": "{amount} kazanıldı",
  "money.booked": "{amount} randevuda bekliyor",
  "money.shop": "Mağazanızdan gelen {amount} dahil",
  "money.help": "Kazanılan: tamamlanan randevular ve size ödenen ücretler. Randevuda bekleyen: henüz tamamlanmamış randevular. İptal edilen randevular sayılmaz.",
  "money.none": "Bu ay henüz kazanç yok. Randevular geldikçe rakamlarınız burada görünecek.",
  "money.loadFailed": "Kazanç bilgileriniz yüklenemedi.",
  "money.retry": "Tekrar deneyin",
  "money.loading": "Kazanç bilgileriniz yükleniyor…",

  "compare.title": "Bu ay ve geçen ay",
  "compare.notEnough": "Tam bir aylık randevunuz olunca ayları karşılaştıracağız.",
  "compare.thisMonth": "Bu ay (beklenen)",
  "compare.lastMonth": "Geçen ay",
  "compare.up": "Geçen aydan {amount} fazla",
  "compare.down": "Geçen aydan {amount} az",
  "compare.same": "Geçen ayla aynı",
  "compare.noLast": "Geçen ay kazanç yok",
  "compare.pace": { one: "Şu ana kadar: ayın 1. gününde {this}, geçen ayın aynı gününde {last}.", other: "Şu ana kadar: ilk {count} günde {this}, geçen ayın aynı günlerinde {last}." },
  "compare.chartTitle": "Son 6 ay",
  "compare.chartLabel": "Son 6 ayın her birindeki kazanç. İçinde bulunduğunuz ay şu ana kadarki tutardır.",
  "compare.soFar": "şu ana kadar",

  "more.comingUp": "Yaklaşan randevular",
  "more.calendar": "Takvimi aç",
  "more.top": "Son 30 gün",
  "more.topServices": "En çok tercih edilen hizmetler",
  "more.topTeam": "En yoğun ekip üyesi",
  "more.reminder": "Hatırlatma gönder",

  "plan.line": "{plan} planı · bu ay {limit} randevunun {used} tanesi kullanıldı",
  "plan.lineNoLimit": "{plan} planı",
  "plan.teamSolo": "Yalnızca siz (en fazla {limit} kişi)",
  "plan.team": { one: "Siz + 1 ekip üyesi (en fazla {limit} kişi)", other: "Siz + {count} ekip üyesi (en fazla {limit} kişi)" },
  "plan.allUsed": "Bu ayki {limit} ücretsiz randevunun hepsi kullanıldı. Müşteriler gelecek aya kadar randevu alamaz.",
  "plan.cta": "Planları gör",

  "setup.progress": "{total} adımdan {done} tanesi tamam",
  "setup.progressLabel": "Kurulum ilerlemesi",
  "setup.next": "Sıradaki",
  "setup.start": "Başla",
  "setup.alsoToDo": "Yapılacak diğer adımlar",
  "setup.goLiveTitle": "Yayına hazırsınız",
  "setup.goLiveBody": "Gereken her şey tamam. Sayfanızı herkese açmak için yayına alın.",
  "setup.saved": "Kaydedildi.",
  "setup.savedNext": "Kaydedildi. Sıradaki: {item}.",
  "setup.savedReady": "Kaydedildi. Yayına hazırsınız.",
  "setup.more": { one: "Sayfanızı geliştirmenin diğer yolları (1)", other: "Sayfanızı geliştirmenin diğer yolları ({count})" },
  "setup.backTitle": "Sayfanızı hazırlıyorsunuz",
  "setup.back": "Kuruluma dön",
};

export const businessOverviewMessages: Messages<typeof en> = { en, tr };
export type BusinessOverviewKey = keyof typeof en;
