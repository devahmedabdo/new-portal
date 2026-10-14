/**
 * The built-in food list — the table the previous version of this app shipped,
 * with English names added.
 *
 * Weighed foods are per 100 g (per 100 ml for milk), the way a label reads;
 * countable ones are per piece, loaf, slice, spoon or scoop. The old table held
 * per-gram figures ("1.65 kcal / g"), which are the same numbers × 100.
 */
import { Food, FoodUnit, LocalizedName } from '../models';

function food(
  id: string,
  ar: string,
  en: string,
  unit: FoodUnit,
  calories: number,
  protein: number,
  carbs: number,
  fat: number,
): Food {
  const per = unit === 'g' || unit === 'ml' ? 100 : 1;
  return { id: `builtin-${id}`, name: { ar, en }, unit, per, values: { calories, protein, carbs, fat } };
}

export const BUILT_IN_FOODS: readonly Food[] = Object.freeze([
  // Protein
  food('chicken', 'دجاج مطبوخ', 'Chicken (cooked)', 'g', 165, 31, 0, 3.6),
  food('beef', 'لحم بقري', 'Beef', 'g', 250, 26, 0, 17),
  food('minced-meat', 'لحم مفروم', 'Minced meat', 'g', 270, 25, 0, 20),
  food('liver', 'كبدة', 'Liver', 'g', 165, 26, 5, 4),
  food('tilapia', 'سمك بلطي', 'Tilapia', 'g', 96, 20, 0, 2),
  food('tuna', 'تونة', 'Tuna', 'g', 132, 29, 0, 1),
  food('salmon', 'سالمون', 'Salmon', 'g', 208, 20, 0, 13),
  food('shrimp', 'جمبري', 'Shrimp', 'g', 99, 24, 0.2, 0.3),
  food('egg', 'بيض كامل', 'Whole egg', 'piece', 70, 6, 0.6, 5),
  food('whey', 'واي بروتين', 'Whey protein', 'scoop', 120, 24, 3, 1.5),

  // Dairy
  food('milk', 'لبن كامل الدسم', 'Whole milk', 'ml', 60, 3.2, 5, 3.2),
  food('yogurt', 'زبادي', 'Yogurt', 'g', 61, 3.5, 4.7, 3.3),
  food('greek-yogurt', 'زبادي يوناني', 'Greek yogurt', 'g', 97, 10, 3.6, 5),
  food('roumy', 'جبنة رومي', 'Roumy cheese', 'g', 410, 25, 2, 33),
  food('qareesh', 'جبنة قريش', 'Cottage cheese (qareesh)', 'g', 98, 11, 3, 4),
  food('mozzarella', 'جبنة موزاريلا', 'Mozzarella', 'g', 280, 28, 3, 17),

  // Grains & bread
  food('rice', 'أرز أبيض مطبوخ', 'White rice (cooked)', 'g', 130, 2.7, 28, 0.3),
  food('pasta', 'مكرونة مطبوخة', 'Pasta (cooked)', 'g', 131, 5, 25, 1),
  food('oats', 'شوفان', 'Oats', 'g', 389, 17, 66, 7),
  food('quinoa', 'كينوا مطبوخة', 'Quinoa (cooked)', 'g', 120, 4.4, 21, 1.9),
  food('baladi-bread', 'عيش بلدي (75 جرام)', 'Baladi bread (75 g)', 'loaf', 200, 7, 38, 2),
  food('shami-bread', 'عيش شامي', 'Shami bread', 'loaf', 165, 5.5, 33, 1.2),
  food('fino', 'فينو', 'Fino bread', 'loaf', 140, 4.5, 26, 2.5),
  food('toast', 'توست أبيض', 'White toast', 'slice', 80, 2.5, 14, 1),

  // Legumes
  food('foul', 'فول مدمس', 'Fava beans (foul)', 'g', 110, 7.5, 20, 0.4),
  food('lentils', 'عدس مطبوخ', 'Lentils (cooked)', 'g', 116, 9, 20, 0.4),
  food('chickpeas', 'حمص مسلوق', 'Chickpeas (boiled)', 'g', 164, 8.9, 27, 2.6),
  food('white-beans', 'فاصوليا بيضاء', 'White beans', 'g', 139, 9.5, 25, 0.5),

  // Vegetables
  food('potatoes', 'بطاطس', 'Potatoes', 'g', 77, 2, 17, 0.1),
  food('sweet-potato', 'بطاطا', 'Sweet potato', 'g', 86, 2, 20, 0.1),
  food('tomato', 'طماطم', 'Tomato', 'piece', 22, 1.1, 4.8, 0.2),
  food('cucumber', 'خيار', 'Cucumber', 'piece', 16, 0.8, 3.8, 0.2),
  food('onion', 'بصل', 'Onion', 'piece', 44, 1.2, 10.3, 0.1),
  food('green-pepper', 'فلفل أخضر', 'Green pepper', 'piece', 24, 0.9, 6, 0.2),
  food('zucchini', 'كوسة', 'Zucchini', 'g', 17, 1.2, 3.1, 0.3),
  food('eggplant', 'باذنجان', 'Eggplant', 'g', 25, 1, 6, 0.2),
  food('molokhia', 'ملوخية', 'Molokhia', 'g', 31, 5.4, 5, 0.4),
  food('garlic', 'ثوم', 'Garlic', 'g', 149, 6.3, 33, 0.5),
  food('carrots', 'جزر', 'Carrots', 'g', 41, 0.9, 10, 0.2),
  food('lettuce', 'خس', 'Lettuce', 'g', 15, 1.4, 2.9, 0.2),
  food('spinach', 'سبانخ', 'Spinach', 'g', 23, 2.9, 3.6, 0.4),
  food('cabbage', 'كرنب', 'Cabbage', 'g', 25, 1.3, 6, 0.1),

  // Fruit
  food('apple', 'تفاح متوسط', 'Apple (medium)', 'piece', 95, 0.5, 25, 0.3),
  food('banana', 'موز', 'Banana', 'piece', 105, 1.3, 27, 0.4),
  food('orange', 'برتقال', 'Orange', 'piece', 62, 1.2, 15.4, 0.2),
  food('dates', 'بلح', 'Date', 'piece', 23, 0.2, 6, 0),
  food('strawberries', 'فراولة', 'Strawberries', 'g', 32, 0.7, 7.7, 0.3),
  food('mango', 'مانجو', 'Mango', 'g', 60, 0.8, 15, 0.4),
  food('grapes', 'عنب', 'Grapes', 'g', 69, 0.7, 18, 0.2),
  food('guava', 'جوافة', 'Guava', 'g', 68, 2.6, 14, 1),
  food('pineapple', 'أناناس', 'Pineapple', 'g', 50, 0.5, 13, 0.1),

  // Nuts & seeds
  food('peanuts', 'فول سوداني', 'Peanuts', 'g', 567, 26, 16, 49),
  food('almonds', 'لوز', 'Almonds', 'g', 579, 21, 22, 50),
  food('cashews', 'كاجو', 'Cashews', 'g', 553, 18, 30, 44),
  food('sunflower-seeds', 'لب عباد الشمس', 'Sunflower seeds', 'g', 584, 21, 20, 51),
  food('sesame', 'سمسم', 'Sesame', 'g', 573, 18, 23, 50),

  // Fats, sweets & sauces
  food('olive-oil', 'زيت زيتون', 'Olive oil', 'tbsp', 119, 0, 0, 13.5),
  food('butter', 'زبدة', 'Butter', 'g', 717, 1, 0.1, 81),
  food('ghee', 'سمنة بلدي', 'Ghee', 'g', 900, 0, 0, 100),
  food('tahini', 'طحينة', 'Tahini', 'g', 595, 17, 21, 53),
  food('mayonnaise', 'مايونيز', 'Mayonnaise', 'g', 680, 1, 1, 75),
  food('ketchup', 'كاتشب', 'Ketchup', 'g', 112, 2, 26, 0.1),
  food('sugar', 'سكر أبيض', 'White sugar', 'g', 400, 0, 100, 0),
  food('honey', 'عسل نحل', 'Honey', 'g', 304, 0.3, 82, 0),
  food('jam', 'مربى', 'Jam', 'g', 278, 0.3, 69, 0.1),
]);

/** What a new line of this food starts at: 100 g, or one piece. */
export const defaultQuantity = (food: Pick<Food, 'unit' | 'per'>): number => food.per;

/**
 * Folds the spellings people type interchangeably, so "احمد" finds "أحمد".
 *
 * Diacritics and tatweel go; the alef forms become one alef; taa marbuta and
 * haa match; alef maqsura and yaa match. Latin text is simply lowercased.
 */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Foods whose Arabic or English name contains every word of `query`, best
 * match first: the name itself, then a name that starts with it, then one
 * with a word that does, then anything that merely contains it. "موز" is a
 * banana before it is the first letters of "موزاريلا".
 */
export function searchFoods(foods: readonly Food[], query: string): Food[] {
  const normalized = normalizeSearch(query);
  const words = normalized.split(' ').filter(Boolean);
  if (!words.length) return [...foods];

  const rank = (name: string): number => {
    const n = normalizeSearch(name);
    if (n === normalized) return 0;
    if (n.startsWith(normalized)) return 1;
    if (n.split(' ').some((word) => word.startsWith(words[0]))) return 2;
    return 3;
  };

  return foods
    .map((food, index) => ({ food, index }))
    .filter(({ food }) => {
      const haystack = `${normalizeSearch(food.name.ar)} ${normalizeSearch(food.name.en)}`;
      return words.every((word) => haystack.includes(word));
    })
    .map((entry) => ({ ...entry, score: Math.min(rank(entry.food.name.ar), rank(entry.food.name.en)) }))
    // Stable within a rank: the list's own order (the user's foods first) decides ties.
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.food);
}

export const nameOf = (name: LocalizedName, lang: string): string =>
  (lang === 'ar' ? name.ar : name.en) || name.ar || name.en;
