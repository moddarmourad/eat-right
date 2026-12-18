import type { Food } from "@/lib/server/foods";

/**
 * Common whole foods with standard USDA (SR Legacy) values per 100 g, so everyday
 * searches always return a clean generic match first, even without a USDA key.
 * Each entry: [name, kcal, protein, carbs, fat, servings, search aliases (incl. Arabic), "typical"?].
 * Rows marked "typical" are home-style recipe averages for regional dishes (recipes vary), shown
 * with the source "Sportlab"; all other rows are USDA reference values.
 */
type Row = [string, number, number, number, number, [string, number][], string[], "typical"?];

const ROWS: Row[] = [
  ["Apple, raw", 52, 0.3, 13.8, 0.2, [["1 medium apple", 182]], ["apple", "apples", "تفاح", "تفاحة"]],
  ["Banana, raw", 89, 1.1, 22.8, 0.3, [["1 medium banana", 118]], ["banana", "bananas", "موز"]],
  ["Orange, raw", 47, 0.9, 11.8, 0.1, [["1 medium orange", 131]], ["orange", "oranges", "برتقال"]],
  ["Strawberries, raw", 32, 0.7, 7.7, 0.3, [["1 cup", 152]], ["strawberry", "strawberries", "فراولة"]],
  ["Blueberries, raw", 57, 0.7, 14.5, 0.3, [["1 cup", 148]], ["blueberry", "blueberries"]],
  ["Grapes, raw", 69, 0.7, 18.1, 0.2, [["1 cup", 151]], ["grape", "grapes", "عنب"]],
  ["Watermelon, raw", 30, 0.6, 7.6, 0.2, [["1 cup diced", 152]], ["watermelon", "بطيخ"]],
  ["Dates, medjool", 277, 1.8, 75, 0.2, [["1 date", 24]], ["date", "dates", "medjool", "تمر", "تمرة"]],
  ["Avocado, raw", 160, 2, 8.5, 14.7, [["1/2 avocado", 100]], ["avocado", "افوكادو", "أفوكادو"]],
  ["Egg, whole, raw", 143, 12.6, 0.7, 9.5, [["1 large egg", 50]], ["egg", "eggs", "بيض", "بيضة"]],
  ["Egg, hard-boiled", 155, 12.6, 1.1, 10.6, [["1 large egg", 50]], ["egg", "eggs", "boiled egg", "بيض", "بيض مسلوق"]],
  ["Egg white, raw", 52, 10.9, 0.7, 0.2, [["1 large egg white", 33]], ["egg white", "egg whites", "بياض البيض"]],
  ["Chicken breast, skinless, roasted", 165, 31, 0, 3.6, [["1 breast", 172]], ["chicken", "chicken breast", "دجاج", "صدر دجاج"]],
  ["Chicken thigh, skinless, roasted", 209, 26, 0, 10.9, [["1 thigh", 116]], ["chicken", "chicken thigh", "دجاج", "فخذ دجاج"]],
  ["Ground beef 85% lean, cooked", 250, 25.9, 0, 15.4, [["3 oz", 85]], ["beef", "ground beef", "mince", "لحم", "لحم مفروم"]],
  ["Salmon, Atlantic, cooked", 206, 22.1, 0, 12.4, [["1 fillet", 154]], ["salmon", "fish", "سلمون", "سمك"]],
  ["Tuna, light, canned in water, drained", 116, 25.5, 0, 0.8, [["1 can", 165]], ["tuna", "تونة", "تونا"]],
  ["Shrimp, cooked", 99, 24, 0.2, 0.3, [["3 oz", 85]], ["shrimp", "prawns", "روبيان", "جمبري"]],
  ["White rice, cooked", 130, 2.7, 28.2, 0.3, [["1 cup", 158]], ["rice", "white rice", "رز", "أرز", "ارز"]],
  ["Brown rice, cooked", 123, 2.7, 25.6, 1, [["1 cup", 195]], ["rice", "brown rice", "رز بني", "أرز بني"]],
  ["Spaghetti, cooked", 158, 5.8, 30.9, 0.9, [["1 cup", 140]], ["pasta", "spaghetti", "macaroni", "معكرونة", "مكرونة"]],
  ["Oats, rolled, dry", 379, 13.2, 67.7, 6.5, [["1/2 cup", 40]], ["oats", "oatmeal", "porridge", "شوفان"]],
  ["Bread, whole wheat", 252, 12.4, 42.7, 3.5, [["1 slice", 32]], ["bread", "whole wheat bread", "خبز", "خبز اسمر"]],
  ["Bread, white", 266, 7.6, 50.6, 3.3, [["1 slice", 25]], ["bread", "white bread", "toast", "خبز", "توست"]],
  ["Pita bread, white", 275, 9.1, 55.7, 1.2, [["1 pita (6.5 in)", 60]], ["pita", "arabic bread", "khubz", "خبز عربي", "خبز"]],
  ["Potato, baked, with skin", 93, 2.5, 21.2, 0.1, [["1 medium potato", 173]], ["potato", "potatoes", "بطاطس", "بطاطا"]],
  ["Sweet potato, baked", 90, 2, 20.7, 0.2, [["1 medium", 114]], ["sweet potato", "بطاطا حلوة"]],
  ["Broccoli, raw", 34, 2.8, 6.6, 0.4, [["1 cup chopped", 91]], ["broccoli", "بروكلي"]],
  ["Spinach, raw", 23, 2.9, 3.6, 0.4, [["1 cup", 30]], ["spinach", "سبانخ"]],
  ["Cucumber, raw", 15, 0.7, 3.6, 0.1, [["1 cup sliced", 104]], ["cucumber", "خيار"]],
  ["Tomato, raw", 18, 0.9, 3.9, 0.2, [["1 medium tomato", 123]], ["tomato", "tomatoes", "طماطم", "بندورة"]],
  ["Carrot, raw", 41, 0.9, 9.6, 0.2, [["1 medium carrot", 61]], ["carrot", "carrots", "جزر"]],
  ["Onion, raw", 40, 1.1, 9.3, 0.1, [["1 medium onion", 110]], ["onion", "onions", "بصل"]],
  ["Lentils, cooked", 116, 9, 20.1, 0.4, [["1 cup", 198]], ["lentils", "lentil", "عدس"]],
  ["Chickpeas, cooked", 164, 8.9, 27.4, 2.6, [["1 cup", 164]], ["chickpeas", "garbanzo", "حمص", "حمص حب"]],
  ["Hummus", 166, 7.9, 14.3, 9.6, [["2 tbsp", 30]], ["hummus", "houmous", "حمص", "حمص بالطحينة"]],
  ["Milk, whole", 61, 3.2, 4.8, 3.3, [["1 cup", 244]], ["milk", "whole milk", "حليب"]],
  ["Milk, skim", 34, 3.4, 5, 0.1, [["1 cup", 245]], ["milk", "skim milk", "حليب خالي الدسم"]],
  ["Greek yogurt, plain, nonfat", 59, 10.2, 3.6, 0.4, [["1 container", 170]], ["yogurt", "greek yogurt", "زبادي", "لبن زبادي"]],
  ["Cheddar cheese", 403, 24.9, 1.3, 33.1, [["1 slice", 28]], ["cheese", "cheddar", "جبن", "جبنة"]],
  ["Feta cheese", 264, 14.2, 4.1, 21.3, [["1 oz", 28]], ["feta", "cheese", "جبنة فيتا", "جبن"]],
  ["Olive oil", 884, 0, 0, 100, [["1 tbsp", 13.5]], ["olive oil", "oil", "زيت زيتون", "زيت"]],
  ["Butter, salted", 717, 0.9, 0.1, 81.1, [["1 tbsp", 14.2]], ["butter", "زبدة"]],
  ["Peanut butter, smooth", 588, 25.1, 19.6, 50.4, [["2 tbsp", 32]], ["peanut butter", "زبدة الفول السوداني"]],
  ["Almonds", 579, 21.2, 21.6, 49.9, [["1 oz (about 23 almonds)", 28]], ["almonds", "almond", "nuts", "لوز"]],
  ["Walnuts", 654, 15.2, 13.7, 65.2, [["1 oz", 28]], ["walnuts", "walnut", "nuts", "جوز"]],
  ["Honey", 304, 0.3, 82.4, 0, [["1 tbsp", 21]], ["honey", "عسل"]],
  ["Sugar, white", 387, 0, 100, 0, [["1 tsp", 4.2]], ["sugar", "سكر"]],
  // ---- More fruit & vegetables (USDA) ----
  ["Mango, raw", 60, 0.8, 15, 0.4, [["1 cup pieces", 165]], ["mango", "مانجو", "منجا"]],
  ["Pineapple, raw", 50, 0.5, 13.1, 0.1, [["1 cup chunks", 165]], ["pineapple", "أناناس", "اناناس"]],
  ["Pear, raw", 57, 0.4, 15.2, 0.1, [["1 medium pear", 178]], ["pear", "كمثرى", "اجاص"]],
  ["Peach, raw", 39, 0.9, 9.5, 0.3, [["1 medium peach", 150]], ["peach", "خوخ", "دراق"]],
  ["Kiwi, raw", 61, 1.1, 14.7, 0.5, [["1 kiwi", 69]], ["kiwi", "كيوي"]],
  ["Pomegranate seeds, raw", 83, 1.7, 18.7, 1.2, [["1/2 cup", 87]], ["pomegranate", "رمان"]],
  ["Raspberries, raw", 52, 1.2, 11.9, 0.7, [["1 cup", 123]], ["raspberry", "raspberries", "توت"]],
  ["Figs, fresh", 74, 0.8, 19.2, 0.3, [["1 medium fig", 50]], ["fig", "figs", "تين"]],
  ["Raisins", 299, 3.1, 79.2, 0.5, [["small box", 43]], ["raisins", "زبيب"]],
  ["Cantaloupe, raw", 34, 0.8, 8.2, 0.2, [["1 cup diced", 156]], ["melon", "cantaloupe", "شمام"]],
  ["Lettuce, romaine, raw", 17, 1.2, 3.3, 0.3, [["1 cup shredded", 47]], ["lettuce", "salad", "خس"]],
  ["Bell pepper, red, raw", 31, 1, 6, 0.3, [["1 medium pepper", 119]], ["pepper", "bell pepper", "capsicum", "فلفل", "فلفل رومي"]],
  ["Mushrooms, white, raw", 22, 3.1, 3.3, 0.3, [["1 cup sliced", 70]], ["mushroom", "mushrooms", "فطر", "مشروم"]],
  ["Zucchini, raw", 17, 1.2, 3.1, 0.3, [["1 medium", 196]], ["zucchini", "courgette", "كوسا"]],
  ["Eggplant, cooked", 35, 0.8, 8.7, 0.2, [["1 cup cubes", 99]], ["eggplant", "aubergine", "باذنجان"]],
  ["Cauliflower, raw", 25, 1.9, 5, 0.3, [["1 cup chopped", 107]], ["cauliflower", "قرنبيط", "زهرة"]],
  ["Green beans, cooked", 35, 1.9, 7.9, 0.3, [["1 cup", 125]], ["green beans", "فاصوليا خضراء"]],
  ["Cabbage, raw", 25, 1.3, 5.8, 0.1, [["1 cup chopped", 89]], ["cabbage", "ملفوف", "كرنب"]],
  ["Okra, cooked", 22, 1.9, 4.5, 0.2, [["1 cup", 160]], ["okra", "bamia", "بامية"]],
  ["Corn, sweet, cooked", 96, 3.4, 21, 1.5, [["1 ear", 103]], ["corn", "sweetcorn", "ذرة"]],
  ["Green peas, cooked", 84, 5.4, 15.6, 0.2, [["1 cup", 160]], ["peas", "بازلاء", "بازيلا"]],
  // ---- Protein (USDA) ----
  ["Chicken drumstick, skinless, roasted", 172, 28.3, 0, 5.7, [["1 drumstick", 44]], ["chicken", "drumstick", "دجاج", "ساق دجاج"]],
  ["Lamb leg, lean, roasted", 191, 28.3, 0, 7.7, [["3 oz", 85]], ["lamb", "mutton", "لحم غنم", "لحم ضأن", "لحم"]],
  ["Tilapia, cooked", 128, 26.2, 0, 2.7, [["1 fillet", 87]], ["tilapia", "fish", "بلطي", "سمك"]],
  ["Cod, cooked", 105, 22.8, 0, 0.9, [["1 fillet", 180]], ["cod", "fish", "سمك القد", "سمك"]],
  ["Sardines, canned in oil, drained", 208, 24.6, 0, 11.5, [["1 can", 92]], ["sardines", "سردين"]],
  ["Tofu, firm", 144, 17.3, 2.8, 8.7, [["1/2 cup", 126]], ["tofu", "توفو"]],
  ["Cottage cheese, 2% fat", 81, 10.5, 4.8, 2.3, [["1/2 cup", 113]], ["cottage cheese", "جبن قريش", "cheese"]],
  ["Mozzarella, part-skim", 254, 24.3, 2.8, 15.9, [["1 oz", 28]], ["mozzarella", "cheese", "موزاريلا", "جبن"]],
  ["Parmesan cheese", 392, 35.8, 3.2, 25.8, [["1 tbsp grated", 5]], ["parmesan", "cheese", "بارميزان", "جبن"]],
  ["Yogurt, plain, whole milk", 61, 3.5, 4.7, 3.3, [["1 cup", 245]], ["yogurt", "yoghurt", "زبادي", "روب", "لبن"]],
  ["Greek yogurt, plain, 2%", 73, 10, 3.9, 1.9, [["1 container", 170]], ["greek yogurt", "yogurt", "زبادي يوناني"]],
  ["Kidney beans, cooked", 127, 8.7, 22.8, 0.5, [["1 cup", 177]], ["kidney beans", "beans", "فاصوليا حمراء"]],
  ["Black beans, cooked", 132, 8.9, 23.7, 0.5, [["1 cup", 172]], ["black beans", "beans", "فاصوليا سوداء"]],
  ["Fava beans, cooked", 110, 7.6, 19.6, 0.4, [["1 cup", 170]], ["fava", "broad beans", "ful", "فول"]],
  // ---- Grains & snacks (USDA) ----
  ["Quinoa, cooked", 120, 4.4, 21.3, 1.9, [["1 cup", 185]], ["quinoa", "كينوا"]],
  ["Couscous, cooked", 112, 3.8, 23.2, 0.2, [["1 cup", 157]], ["couscous", "كسكس"]],
  ["Bulgur, cooked", 83, 3.1, 18.6, 0.2, [["1 cup", 182]], ["bulgur", "burghul", "برغل"]],
  ["Corn flakes cereal", 357, 7.5, 84.1, 0.4, [["1 cup", 28]], ["cornflakes", "corn flakes", "cereal", "كورن فليكس"]],
  ["Popcorn, air-popped", 387, 12.9, 77.8, 4.5, [["1 cup", 8]], ["popcorn", "فشار", "بوشار"]],
  ["French fries, restaurant", 312, 3.4, 41.4, 14.7, [["medium serving", 117]], ["fries", "french fries", "chips", "بطاطس مقلية"]],
  ["Potato chips, salted", 536, 7, 53, 35, [["1 oz", 28]], ["crisps", "potato chips", "chips", "شيبس"]],
  ["Dark chocolate, 70-85% cocoa", 598, 7.8, 45.9, 42.6, [["1 oz", 28]], ["dark chocolate", "chocolate", "شوكولاتة"]],
  ["Milk chocolate", 535, 7.6, 59.4, 29.7, [["1 bar (1.55 oz)", 44]], ["milk chocolate", "chocolate", "شوكولاتة"]],
  ["Ice cream, vanilla", 207, 3.5, 23.6, 11, [["1/2 cup", 66]], ["ice cream", "ايس كريم", "آيس كريم", "بوظة"]],
  ["Croissant, butter", 406, 8.2, 45.8, 21, [["1 medium croissant", 57]], ["croissant", "كرواسون"]],
  ["Pizza, cheese, regular crust", 266, 11.4, 33.3, 9.7, [["1 slice", 107]], ["pizza", "بيتزا"]],
  // ---- Nuts, seeds, sauces & drinks (USDA) ----
  ["Cashews", 553, 18.2, 30.2, 43.9, [["1 oz", 28]], ["cashew", "cashews", "nuts", "كاجو"]],
  ["Pistachios", 560, 20.2, 27.2, 45.3, [["1 oz (49 kernels)", 28]], ["pistachio", "pistachios", "nuts", "فستق", "فستق حلبي"]],
  ["Peanuts, dry roasted", 585, 23.7, 21.5, 49.7, [["1 oz", 28]], ["peanuts", "nuts", "فول سوداني"]],
  ["Tahini (sesame paste)", 595, 17, 21.2, 53.8, [["1 tbsp", 15]], ["tahini", "tahina", "طحينة", "طحينية"]],
  ["Chia seeds", 486, 16.5, 42.1, 30.7, [["1 tbsp", 12]], ["chia", "chia seeds", "بذور الشيا"]],
  ["Mayonnaise", 680, 1, 0.6, 74.9, [["1 tbsp", 13.8]], ["mayo", "mayonnaise", "مايونيز"]],
  ["Ketchup", 101, 1, 27.4, 0.1, [["1 tbsp", 17]], ["ketchup", "كاتشب"]],
  ["Orange juice", 45, 0.7, 10.4, 0.2, [["1 cup", 248]], ["orange juice", "juice", "عصير برتقال"]],
  ["Cola soft drink", 42, 0, 10.6, 0, [["1 can (355 ml)", 368]], ["cola", "coke", "soda", "pepsi", "كولا", "بيبسي"]],
  ["Coconut water", 19, 0.7, 3.7, 0.2, [["1 cup", 240]], ["coconut water", "ماء جوز الهند"]],
  ["Coffee, black", 1, 0.1, 0, 0, [["1 cup", 237]], ["coffee", "americano", "قهوة"]],
  // ---- Regional dishes & products (typical recipes) ----
  ["Falafel", 333, 13.3, 31.8, 17.8, [["1 patty", 17]], ["falafel", "taameya", "فلافل", "طعمية"]],
  ["Chicken shawarma (meat only)", 216, 24, 3, 12, [["1 portion", 150]], ["shawarma", "chicken shawarma", "شاورما", "شاورما دجاج"], "typical"],
  ["Chicken shawarma wrap", 230, 12, 24, 9.5, [["1 wrap", 250]], ["shawarma", "shawarma wrap", "shawarma sandwich", "شاورما", "ساندويش شاورما"], "typical"],
  ["Chicken kabsa / machboos (rice and chicken)", 175, 9, 20, 6.5, [["1 plate", 400]], ["kabsa", "machboos", "majboos", "كبسة", "مجبوس", "مكبوس"], "typical"],
  ["Lamb mandi (rice and lamb)", 188, 10, 20, 7.5, [["1 plate", 400]], ["mandi", "lamb mandi", "مندي", "مندي لحم"], "typical"],
  ["Chicken biryani", 180, 9, 22, 6.5, [["1 plate", 350]], ["biryani", "برياني"], "typical"],
  ["Shish tawook (grilled chicken)", 165, 25, 2, 6.5, [["1 skewer", 120]], ["shish tawook", "tawook", "شيش طاووق", "طاووق"], "typical"],
  ["Kofta kebab, grilled", 250, 18, 4, 18, [["1 skewer", 90]], ["kofta", "kebab", "kabab", "كفتة", "كباب"], "typical"],
  ["Mutabbal / baba ghanoush", 130, 3, 7, 10, [["2 tbsp", 30]], ["mutabbal", "baba ganoush", "baba ghanoush", "متبل", "بابا غنوج"], "typical"],
  ["Tabbouleh", 120, 2.6, 12.6, 7, [["1 cup", 160]], ["tabbouleh", "tabouli", "تبولة"], "typical"],
  ["Fattoush salad", 92, 1.8, 9, 5.5, [["1 bowl", 200]], ["fattoush", "فتوش"], "typical"],
  ["Labneh", 166, 6, 4, 14, [["2 tbsp", 30]], ["labneh", "labne", "لبنة"], "typical"],
  ["Halloumi cheese", 321, 21, 2.2, 25, [["1 slice", 30]], ["halloumi", "حلوم", "جبنة حلوم"], "typical"],
  ["Laban (drinking yogurt)", 58, 3.2, 4.6, 3, [["1 cup (240 ml)", 245]], ["laban", "ayran", "لبن", "لبن عيران"], "typical"],
  ["Manakish za'atar", 331, 7, 42, 15, [["1 piece", 120]], ["manakish", "manakeesh", "zaatar", "مناقيش", "منقوشة زعتر"], "typical"],
  ["Manakish cheese", 297, 12, 33, 13, [["1 piece", 140]], ["manakish", "cheese manakish", "مناقيش جبنة", "منقوشة جبنة"], "typical"],
  ["Foul medames (with olive oil)", 132, 7, 16, 4.5, [["1 bowl", 250]], ["foul", "ful medames", "فول", "فول مدمس"], "typical"],
  ["Shakshuka", 98, 6, 5, 6, [["1 serving", 250]], ["shakshuka", "شكشوكة"], "typical"],
  ["Lentil soup (shorbat adas)", 70, 4, 10, 1.5, [["1 bowl", 300]], ["lentil soup", "adas", "شوربة عدس"], "typical"],
  ["Harees", 111, 7, 13, 3.5, [["1 bowl", 300]], ["harees", "harissa", "هريس"], "typical"],
  ["Luqaimat", 359, 4, 52, 15, [["5 pieces", 60]], ["luqaimat", "lugaimat", "لقيمات"], "typical"],
  ["Kunafa", 379, 7, 45, 19, [["1 piece", 150]], ["kunafa", "knafeh", "كنافة"], "typical"],
  ["Samosa, vegetable, fried", 266, 5, 30, 14, [["1 samosa", 50]], ["samosa", "sambousek", "سمبوسة", "سمبوسك"], "typical"],
  ["Karak chai", 59, 1.8, 9, 1.8, [["1 cup", 200]], ["karak", "chai", "tea", "كرك", "شاي كرك"], "typical"],
  ["Arabic coffee (gahwa)", 2, 0.1, 0.3, 0, [["1 finjan", 30]], ["arabic coffee", "gahwa", "قهوة عربية"], "typical"],
  ["Whey protein powder", 400, 80, 10, 5, [["1 scoop", 30]], ["whey", "protein powder", "protein shake", "بروتين", "واي بروتين"], "typical"],
];

export const FOOD_BASICS: Array<Food & { aliases: string[] }> = ROWS.map(
  ([name, kcal, protein, carbs, fat, servings, aliases, typical], i) => ({
    id: `basic:${i + 1}`,
    name,
    brand: "",
    source: typical ? "Sportlab" : "USDA",
    per100g: { kcal, protein, carbs, fat, fiber: null, sugar: null },
    servings: servings.map(([label, grams]) => ({ label, grams })),
    aliases: aliases.map((a) => a.toLowerCase()),
  })
);

/**
 * Popular UAE / GCC brands that the open databases cover poorly. Values are typical per 100 g
 * (or 100 ml) from the products' usual labels: recipes change, so they are shown as typical
 * values (source "Sportlab") and a scanned barcode with label data always wins.
 * Each entry: [brand, brand search words, product, kcal, protein, carbs, fat, servings, aliases].
 */
type BrandRow = [string, string[], string, number, number, number, number, [string, number][], string[]];

const ALMARAI = ["almarai", "al marai", "المراعي"];
const RAWABI = ["rawabi", "الروابي"];
const AL_AIN = ["al ain", "alain", "العين"];
const TIFFANY = ["tiffany", "تيفاني"];
const AL_ISLAMI = ["al islami", "islami", "الاسلامي", "الإسلامي"];
const BATEEL = ["bateel", "بتيل"];
const MODERN = ["modern bakery", "مودرن"];

const BRAND_ROWS: BrandRow[] = [
  ["Almarai", ALMARAI, "Fresh milk, full fat", 63, 3.2, 4.8, 3.5, [["1 cup (250 ml)", 250]], ["milk", "حليب"]],
  ["Almarai", ALMARAI, "Fresh milk, low fat", 46, 3.3, 4.9, 1.5, [["1 cup (250 ml)", 250]], ["milk", "low fat", "حليب"]],
  ["Almarai", ALMARAI, "Laban, full fat", 60, 3.1, 4.5, 3.3, [["1 cup (250 ml)", 250]], ["laban", "لبن"]],
  ["Almarai", ALMARAI, "Laban, low fat", 42, 3.2, 4.6, 1.2, [["1 cup (250 ml)", 250]], ["laban", "low fat", "لبن"]],
  ["Almarai", ALMARAI, "Zabadi yoghurt, full fat", 66, 3.3, 4.6, 3.8, [["1 cup (170 g)", 170]], ["yogurt", "yoghurt", "zabadi", "زبادي"]],
  ["Almarai", ALMARAI, "Orange juice, no added sugar", 45, 0.6, 10.5, 0, [["1 bottle (200 ml)", 200]], ["juice", "orange", "عصير", "برتقال"]],
  ["Almarai", ALMARAI, "Mixed fruit juice", 50, 0.3, 12.2, 0, [["1 bottle (200 ml)", 200]], ["juice", "mixed fruit", "cocktail", "عصير", "كوكتيل"]],
  ["7 Days", ["7 days", "7days", "seven days", "سفن دايز"], "Croissant, chocolate filled", 430, 6.5, 47, 24, [["1 croissant", 60]], ["croissant", "كرواسون"]],
  ["Al Rawabi", RAWABI, "Fresh milk, full fat", 62, 3.1, 4.7, 3.4, [["1 cup (250 ml)", 250]], ["milk", "حليب"]],
  ["Al Rawabi", RAWABI, "Laban, full fat", 58, 3.1, 4.5, 3, [["1 cup (250 ml)", 250]], ["laban", "لبن"]],
  ["Al Ain Farms", AL_AIN, "Fresh milk, full fat", 62, 3.1, 4.7, 3.4, [["1 cup (250 ml)", 250]], ["milk", "حليب"]],
  ["Al Ain Farms", [...AL_AIN, "camel"], "Camel milk", 58, 3.3, 4.5, 3, [["1 cup (250 ml)", 250]], ["camel milk", "milk", "حليب ابل", "حليب نوق"]],
  ["Al Ain", AL_AIN, "Drinking water", 0, 0, 0, 0, [["1 bottle (500 ml)", 500]], ["water", "مياه", "ماء"]],
  ["Masafi", ["masafi", "مسافي"], "Drinking water", 0, 0, 0, 0, [["1 bottle (500 ml)", 500]], ["water", "مياه", "ماء"]],
  ["Masafi", ["masafi", "مسافي"], "Orange juice", 45, 0.6, 10.5, 0, [["1 bottle (200 ml)", 200]], ["juice", "orange", "عصير", "برتقال"]],
  ["Mai Dubai", ["mai dubai", "maidubai", "ماي دبي"], "Drinking water", 0, 0, 0, 0, [["1 bottle (500 ml)", 500]], ["water", "مياه", "ماء"]],
  ["Lacnor", ["lacnor", "لاكنور"], "Orange juice", 46, 0.5, 11, 0, [["1 pack (180 ml)", 180]], ["juice", "orange", "عصير", "برتقال"]],
  ["Lacnor", ["lacnor", "لاكنور"], "Long life milk, full cream", 61, 3, 4.6, 3.4, [["1 pack (180 ml)", 180]], ["milk", "حليب"]],
  ["Rani", ["rani", "راني"], "Float orange juice drink", 50, 0, 12.3, 0.1, [["1 can (240 ml)", 240]], ["juice", "float", "orange", "عصير"]],
  ["Barakat", ["barakat", "بركات"], "Fresh orange juice", 45, 0.7, 10.4, 0.2, [["1 bottle (330 ml)", 330]], ["juice", "orange", "عصير", "برتقال"]],
  ["Oman", ["oman chips", "chips oman", "عمان", "شيبس عمان"], "Chips, chili flavour", 520, 6.5, 52, 31, [["1 small bag (15 g)", 15], ["1 large bag (60 g)", 60]], ["chips", "crisps", "chili", "شيبس"]],
  ["Krambals", ["krambals", "كرمبلز", "كرامبلز"], "Corn sticks, cheese", 520, 6, 60, 28, [["1 bag (21 g)", 21]], ["chips", "corn", "snack", "cheese", "شيبس"]],
  ["Pofak", ["pofak", "pofk", "بفك", "پفک"], "Cheese puffs", 540, 6, 55, 33, [["1 bag (30 g)", 30]], ["chips", "puffs", "cheese", "snack", "شيبس"]],
  ["Hunter's", ["hunter", "هنترز"], "Gourmet potato chips", 525, 6, 52, 33, [["1 bag (40 g)", 40]], ["chips", "crisps", "potato", "hunters", "شيبس"]],
  ["Tiffany", TIFFANY, "Break wafer bar, chocolate", 520, 6, 61, 28, [["1 bar (22 g)", 22]], ["break", "wafer", "chocolate", "شوكولاتة", "بريك"]],
  ["Tiffany", TIFFANY, "Digestive biscuits", 480, 7, 65, 21, [["2 biscuits", 30]], ["digestive", "biscuit", "biscuits", "بسكويت"]],
  ["Tiffany", TIFFANY, "Cream biscuits", 490, 5.5, 68, 22, [["2 biscuits", 25]], ["cream", "biscuit", "biscuits", "بسكويت"]],
  ["Patchi", ["patchi", "باتشي"], "Milk chocolate", 550, 7, 53, 34, [["1 piece", 10]], ["chocolate", "شوكولاتة"]],
  ["Bateel", BATEEL, "Dates, plain", 282, 2.5, 75, 0.4, [["1 date", 12]], ["dates", "تمر"]],
  ["Bateel", BATEEL, "Gourmet date with almond", 390, 5, 62, 13, [["1 piece", 15]], ["dates", "stuffed", "almond", "تمر محشي"]],
  ["Al Islami", AL_ISLAMI, "Chicken samosa", 250, 9, 28, 11, [["1 piece", 25]], ["samosa", "سمبوسة"]],
  ["Al Islami", AL_ISLAMI, "Chicken nuggets", 255, 13, 17, 15, [["5 pieces", 90]], ["nuggets", "chicken", "ناجتس"]],
  ["Al Islami", AL_ISLAMI, "Beef burger patty", 260, 16, 4, 20, [["1 patty", 56]], ["burger", "beef", "برجر"]],
  ["Modern Bakery", MODERN, "White sliced bread", 265, 8.5, 50, 3.3, [["1 slice", 28]], ["bread", "white", "خبز"]],
  ["Modern Bakery", MODERN, "Arabic bread", 275, 9, 55, 1.3, [["1 loaf", 60]], ["bread", "arabic", "khubz", "خبز عربي"]],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Branded products only appear when the search names the brand, so "milk" still shows plain milk first. */
const BRANDED: Array<Food & { aliases: string[]; brandWords: string[] }> = BRAND_ROWS.map(
  ([brand, brandWords, name, kcal, protein, carbs, fat, servings, aliases]) => ({
    id: `brand:${slug(brand)}-${slug(name)}`,
    name,
    brand,
    source: "Sportlab",
    per100g: { kcal, protein, carbs, fat, fiber: null, sugar: null },
    servings: servings.map(([label, grams]) => ({ label, grams })),
    aliases: aliases.map((a) => a.toLowerCase()),
    brandWords: brandWords.map((b) => b.toLowerCase()),
  })
);

/** Basics whose name or aliases match every word of the query. */
export function matchBasics(query: string): Food[] {
  const q = query.toLowerCase().trim();
  const words = q.split(/\s+/).filter(Boolean);
  const branded = BRANDED.filter((food) => {
    if (!food.brandWords.some((b) => q.includes(b))) return false;
    const haystack = [food.brand.toLowerCase(), food.name.toLowerCase(), ...food.brandWords, ...food.aliases].join(" | ");
    return words.every((w) => haystack.includes(w));
  });
  return [...branded, ...FOOD_BASICS.filter((food) => {
    const haystack = [food.name.toLowerCase(), ...food.aliases].join(" | ");
    return food.aliases.includes(q) || words.every((w) => haystack.includes(w));
  })].map((food) => ({
    id: food.id,
    name: food.name,
    brand: food.brand,
    source: food.source,
    per100g: food.per100g,
    servings: food.servings,
  }));
}
