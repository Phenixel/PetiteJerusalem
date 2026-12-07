/**
 * The 'Hanouka doughnut recipe, the little surprise behind the doughnut drawn
 * on the left of the home page greeting during the feast (HolidayGreeting.vue,
 * BeignetRecipe.vue). The recipe was sent by the owner on December 7, 2026,
 * in French; English and Hebrew are translated from it.
 */
export interface Recipe {
  title: string;
  intro: string;
  ingredientsTitle: string;
  ingredients: string[];
  stepsTitle: string;
  steps: string[];
}

type RecipeLocale = "fr" | "en" | "he";

export const BEIGNET_RECIPE: Record<RecipeLocale, Recipe> = {
  fr: {
    title: "Les beignets de 'Hanouka",
    intro: "Des beignets ultra moelleux, bien gonflés, et sans lait ni beurre !",
    ingredientsTitle: "Ingrédients",
    ingredients: [
      "1,2 kg de farine",
      "4 œufs",
      "100 g de sucre",
      "100 ml d'huile",
      "500 ml d'eau",
      "2 cuillères à soupe de levure boulangère",
      "1 cuillère à soupe de vodka ou de whisky",
      "150 à 200 g de farine supplémentaire",
      "2 sachets de sucre vanillé",
    ],
    stepsTitle: "Préparation",
    steps: [
      "Dans la cuve du robot, mettre tous les ingrédients, sauf les 150 à 200 g de farine supplémentaire.",
      "Pétrir la pâte, puis ajouter peu à peu les 150 à 200 g de farine supplémentaire, jusqu'à obtenir une belle pâte souple et homogène.",
      "Former des petites boules de 50 g chacune et les déposer sur des carrés de papier sulfurisé.",
      "Laisser lever 1 h à 1 h 30, jusqu'à ce que les beignets soient bien gonflés.",
      "Faire chauffer l'huile à 160 ou 170 °C, pas plus !",
      "Déposer délicatement les beignets dans l'huile avec leur carré de papier sulfurisé. Retirer le papier dès qu'il se détache.",
      "Faire dorer les beignets environ 2 min 30 à 3 min de chaque côté, puis les déposer sur du papier absorbant.",
      "Garnir selon vos envies : chocolat, confiture, pâte à tartiner, ou simplement du sucre glace !",
    ],
  },
  en: {
    title: "Chanukah doughnuts",
    intro: "Very soft, well-risen doughnuts, with no milk and no butter!",
    ingredientsTitle: "Ingredients",
    ingredients: [
      "1.2 kg flour",
      "4 eggs",
      "100 g sugar",
      "100 ml oil",
      "500 ml water",
      "2 tablespoons baker's yeast",
      "1 tablespoon vodka or whisky",
      "150 to 200 g extra flour",
      "2 sachets of vanilla sugar",
    ],
    stepsTitle: "Method",
    steps: [
      "Put all the ingredients in the mixer bowl, except the 150 to 200 g of extra flour.",
      "Knead the dough, then add the 150 to 200 g of extra flour little by little, until the dough is smooth and supple.",
      "Shape small balls of 50 g each and set them on squares of baking paper.",
      "Leave to rise for 1 to 1½ hours, until the doughnuts are well puffed up.",
      "Heat the oil to 160 or 170 °C, no more!",
      "Gently lower the doughnuts into the oil on their square of paper. Remove the paper as soon as it comes off.",
      "Fry until golden, about 2½ to 3 minutes on each side, then drain on paper towels.",
      "Fill them as you like: chocolate, jam, spread, or simply icing sugar!",
    ],
  },
  he: {
    title: "סופגניות לחנוכה",
    intro: "סופגניות רכות במיוחד, תפוחות היטב, בלי חלב ובלי חמאה!",
    ingredientsTitle: "מצרכים",
    ingredients: [
      "1.2 ק״ג קמח",
      "4 ביצים",
      "100 גרם סוכר",
      "100 מ״ל שמן",
      "500 מ״ל מים",
      "2 כפות שמרים",
      "כף וודקה או ויסקי",
      "150 עד 200 גרם קמח נוסף",
      "2 שקיות סוכר וניל",
    ],
    stepsTitle: "אופן ההכנה",
    steps: [
      "שמים בקערת המיקסר את כל המצרכים, חוץ מ־150 עד 200 גרם הקמח הנוסף.",
      "לשים את הבצק, ומוסיפים בהדרגה את 150 עד 200 גרם הקמח הנוסף, עד לקבלת בצק רך ואחיד.",
      "יוצרים כדורים קטנים של 50 גרם כל אחד ומניחים אותם על ריבועי נייר אפייה.",
      "מניחים לתפיחה שעה עד שעה וחצי, עד שהסופגניות תופחות היטב.",
      "מחממים את השמן ל־160 או 170 מעלות, לא יותר!",
      "מניחים בעדינות את הסופגניות בשמן עם ריבוע הנייר שלהן. מוציאים את הנייר ברגע שהוא מתנתק.",
      "מטגנים עד להזהבה, כשתי דקות וחצי עד שלוש דקות מכל צד, ומניחים על נייר סופג.",
      "ממלאים כרצונכם: שוקולד, ריבה, ממרח, או פשוט אבקת סוכר!",
    ],
  },
};

/** The recipe in the reader's language, French when it has none. */
export function beignetRecipe(locale: string): Recipe {
  return BEIGNET_RECIPE[locale as RecipeLocale] ?? BEIGNET_RECIPE.fr;
}
