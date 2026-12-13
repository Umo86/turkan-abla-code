export const mockBusinesses = [
  { id: "dummy-1", name: "Camden Retreat (Mock)", primaryCategory: "Spa & Massage", profileImage: "/cat_spa_1783603359098.jpg", rating: 4.9, borough: "Camden", postcode: "NW1", lat: 51.5390, lng: -0.1426, about: "A relaxing spa retreat in the heart of Camden." },
  { id: "dummy-2", name: "Islington Cuts (Mock)", primaryCategory: "Hair Styling", profileImage: "/hero_hair_styling_1783536068530.jpg", rating: 4.7, borough: "Islington", postcode: "N1", lat: 51.5361, lng: -0.1030, about: "Premium hair styling and coloring services." },
  { id: "dummy-3", name: "Chelsea Nails (Mock)", primaryCategory: "Nails", profileImage: "/cat_nails_1783603350014.jpg", rating: 4.8, borough: "Kensington and Chelsea", postcode: "SW3", lat: 51.4875, lng: -0.1687, about: "Luxury manicures and pedicures in Chelsea." },
  { id: "dummy-4", name: "Westminster Aesthetics (Mock)", primaryCategory: "Aesthetics", profileImage: "/cat_aesthetics_1783603369394.jpg", rating: 5.0, borough: "Westminster", postcode: "W1", lat: 51.5133, lng: -0.1436, about: "Advanced aesthetics and skincare treatments." },
  { id: "dummy-5", name: "Hackney Glam (Mock)", primaryCategory: "Makeup", profileImage: "/cat_makeup_1783603340316.jpg", rating: 4.6, borough: "Hackney", postcode: "E8", lat: 51.5450, lng: -0.0553, about: "Professional makeup artistry for all occasions." },
  { id: "dummy-6", name: "Southwark Smooth (Mock)", primaryCategory: "Laser Hair Removal", profileImage: "/cat_hair_1783603331280.jpg", rating: 4.9, borough: "Southwark", postcode: "SE1", lat: 51.5028, lng: -0.0980, about: "Painless laser hair removal specialists." },
  { id: "dummy-7", name: "Lambeth Lashes (Mock)", primaryCategory: "Lashes & Brows", profileImage: "/facials_skin_1783538105131.jpg", rating: 4.8, borough: "Lambeth", postcode: "SW9", lat: 51.4633, lng: -0.1150, about: "Expert lash extensions and brow shaping." },
  { id: "dummy-8", name: "Tower Hamlets Barber (Mock)", primaryCategory: "Barbering", profileImage: "/avatar_man_1783612481013.jpg", rating: 4.7, borough: "Tower Hamlets", postcode: "E1", lat: 51.5167, lng: -0.0500, about: "Classic barbering and modern cuts." },
  { id: "dummy-9", name: "Wandsworth Fillers (Mock)", primaryCategory: "Botox & Fillers", profileImage: "/vogue_glamorous_woman_1783616497225.jpg", rating: 4.9, borough: "Wandsworth", postcode: "SW18", lat: 51.4560, lng: -0.1916, about: "Doctor-led dermal fillers and anti-aging injections." },
  { id: "dummy-10", name: "Greenwich Glow (Mock)", primaryCategory: "Tanning", profileImage: "/media__1783615461440.png", rating: 4.5, borough: "Greenwich", postcode: "SE10", lat: 51.4826, lng: -0.0077, about: "Sunless tanning for a perfect, natural glow." }
];

export const mockStaff = [
  { id: "s1", name: "Emma Smith", title: "Senior Stylist", rating: 4.9, reviews: 124, image: "/avatar_woman_1783612471475.jpg", hideFromProfile: false, services: [
    { id: "srv1", name: "Signature Treatment", duration: 60, price: 80, description: "Our most popular signature treatment." },
    { id: "srv2", name: "Express Service", duration: 30, price: 45, description: "A quick refresh when you are short on time." }
  ] },
  { id: "s2", name: "David Jones", title: "Specialist", rating: 4.8, reviews: 89, image: "/avatar_man_1783612481013.jpg", hideFromProfile: false, services: [
    { id: "srv1", name: "Signature Treatment", duration: 60, price: 80, description: "Our most popular signature treatment." }
  ] },
];

export const mockSpecialOffers = [
  { id: "offer1", title: "Summer Glow Package", discount: "20% OFF", description: "Book any two treatments and get 20% off your total.", validUntil: "2026-08-31" },
];
