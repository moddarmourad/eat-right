import type { Food } from "@/lib/server/foods";

/**
 * Common whole foods with standard USDA (SR Legacy) values per 100 g, so everyday
 * searches always return a clean generic match first, even without a USDA key.
 * Each entry: [name, kcal, protein, carbs, fat, servings, search aliases (incl. Arabic)].
 */
type Row = [string, number, number, number, number, [string, number][], string[]];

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
];

export const FOOD_BASICS: Array<Food & { aliases: string[] }> = ROWS.map(
  ([name, kcal, protein, carbs, fat, servings, aliases], i) => ({
    id: `basic:${i + 1}`,
    name,
    brand: "",
    source: "USDA",
    per100g: { kcal, protein, carbs, fat, fiber: null, sugar: null },
    servings: servings.map(([label, grams]) => ({ label, grams })),
    aliases: aliases.map((a) => a.toLowerCase()),
  })
);

/** Basics whose name or aliases match every word of the query. */
export function matchBasics(query: string): Food[] {
  const q = query.toLowerCase().trim();
  const words = q.split(/\s+/).filter(Boolean);
  return FOOD_BASICS.filter((food) => {
    const haystack = [food.name.toLowerCase(), ...food.aliases].join(" | ");
    return food.aliases.includes(q) || words.every((w) => haystack.includes(w));
  }).map((food) => ({
    id: food.id,
    name: food.name,
    brand: food.brand,
    source: food.source,
    per100g: food.per100g,
    servings: food.servings,
  }));
}
