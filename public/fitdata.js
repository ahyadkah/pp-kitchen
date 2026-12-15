/* Ritmo: данные фитнес-трекера — общие для кабинета (/my) и сервера (server/fit.js).
   База продуктов и блюд (КБЖУ на 100 г, типичная порция), упражнения, забавные факты про поднятый объём,
   правила прогрессии. Названия — по-русски, узбекски (латиница) и английски: поиск идёт по всем трём.
   КБЖУ — ориентировочные, по справочникам состава продуктов; продукты из меню Ritmo — те же, что в server/menu.json. */
(function (root) {
  'use strict';

  /* Порции: ключ → подпись (переводится словарём страницы). Жидкое — в миллилитрах. */
  const UNITS = {
    g: '100 г', p: 'порция', pc: 'штука', gl: 'стакан', sl: 'ломтик', pce: 'кусок', tb: 'столовая ложка', ts: 'чайная ложка', hd: 'горсть',
    cup: 'чашка', can: 'банка', sk: 'шампур', btl: 'бутылка 0,5 л', sc: 'мерная ложка', sh: 'стопка', bar: 'ряд плитки',
  };
  const LIQUID = new Set(['gl', 'cup', 'can', 'btl', 'sh']);
  const CATS = { uz: 'Узбекская кухня', soup: 'Супы', grain: 'Крупы, хлеб, гарниры', meat: 'Мясо, рыба, яйца', dairy: 'Молочное', veg: 'Овощи', fruit: 'Фрукты и ягоды',
    nuts: 'Орехи и сухофрукты', fast: 'Фастфуд и выпечка', sweet: 'Сладкое, масла, соусы', drink: 'Напитки', sport: 'Спортпит' };

  /* [id, русское, узбекское, английское, ккал, белки, жиры, углеводы (на 100 г), порция в граммах, ключ порции, раздел] */
  const F = [
    // ---------- узбекская кухня ----------
    ['osh', 'Плов (ош)', 'Osh (palov)', 'Plov (pilaf)', 230, 6.2, 12, 24.5, 350, 'p', 'uz'],
    ['lagman', 'Лагман (суп)', 'Suyuq lag‘mon', 'Lagman soup', 95, 5, 4, 10, 450, 'p', 'uz'],
    ['lagman_fr', 'Лагман жареный', 'Qovurma lag‘mon', 'Fried lagman', 165, 7, 7, 19, 350, 'p', 'uz'],
    ['manti', 'Манты', 'Manti', 'Manti (steamed dumplings)', 220, 10, 12, 19, 60, 'pc', 'uz'],
    ['somsa', 'Самса с мясом', 'Go‘shtli somsa', 'Samsa with meat', 320, 10, 19, 27, 120, 'pc', 'uz'],
    ['chuchvara', 'Чучвара', 'Chuchvara', 'Chuchvara (dumplings)', 220, 10, 9, 25, 250, 'p', 'uz'],
    ['non', 'Нон (лепёшка)', 'Non', 'Non (flatbread)', 250, 8, 2, 50, 50, 'sl', 'uz'],
    ['patir', 'Патыр', 'Patir non', 'Patyr (rich flatbread)', 330, 8, 10, 52, 60, 'sl', 'uz'],
    ['kabob_lamb', 'Шашлык из баранины', 'Qo‘y go‘shti kabob', 'Lamb shashlik', 280, 18, 23, 0.5, 100, 'sk', 'uz'],
    ['kabob_beef', 'Шашлык из говядины', 'Mol go‘shti kabob', 'Beef shashlik', 220, 22, 14, 1, 100, 'sk', 'uz'],
    ['kabob_chick', 'Шашлык из курицы', 'Tovuq kabob', 'Chicken shashlik', 180, 22, 10, 1, 100, 'sk', 'uz'],
    ['lula', 'Люля-кебаб', 'Qiyma kabob', 'Lula kebab', 270, 16, 22, 3, 100, 'sk', 'uz'],
    ['qozon_kabob', 'Казан-кабоб', 'Qozon kabob', 'Kazan kabob', 250, 12, 18, 12, 300, 'p', 'uz'],
    ['dimlama', 'Димлама', 'Dimlama', 'Dimlama (meat and vegetable stew)', 110, 6, 6, 8, 400, 'p', 'uz'],
    ['norin', 'Нарын', 'Norin', 'Naryn', 190, 14, 8, 15, 300, 'p', 'uz'],
    ['xonim', 'Ханум', 'Xonim', 'Khanum (steamed roll)', 180, 7, 8, 20, 250, 'p', 'uz'],
    ['dolma', 'Долма', 'Do‘lma', 'Dolma', 160, 8, 11, 7, 250, 'p', 'uz'],
    ['achchiq', 'Ачичук (помидоры с луком)', 'Achchiq-chuchuk', 'Achichuk salad', 25, 1, 0.2, 5, 150, 'p', 'uz'],
    ['suzma', 'Сузьма', 'Suzma', 'Suzma (strained yogurt)', 120, 9, 7, 5, 100, 'p', 'uz'],
    ['ayron', 'Айран', 'Ayron', 'Ayran', 35, 1.7, 1.5, 2.5, 250, 'gl', 'uz'],
    ['qurt', 'Курт', 'Qurt', 'Qurt (dried cheese balls)', 340, 33, 20, 7, 15, 'pc', 'uz'],
    ['qaymoq', 'Каймак', 'Qaymoq', 'Kaymak (clotted cream)', 380, 3, 39, 3, 20, 'tb', 'uz'],
    ['holva', 'Халва', 'Holva', 'Halva', 516, 11.6, 29.7, 54, 30, 'pce', 'uz'],
    ['chakchak', 'Чак-чак', 'Chak-chak', 'Chak-chak', 460, 6, 20, 64, 50, 'p', 'uz'],
    // ---------- супы ----------
    ['shorva', 'Шурпа', 'Sho‘rva', 'Shurpa (meat soup)', 65, 4, 3.5, 4.5, 450, 'p', 'soup'],
    ['mastava', 'Мастава', 'Mastava', 'Mastava (rice soup)', 75, 3.5, 3, 9, 400, 'p', 'soup'],
    ['moshxorda', 'Мошхурда', 'Moshxo‘rda', 'Moshkhurda (mung bean soup)', 90, 5, 3, 11, 400, 'p', 'soup'],
    ['mampar', 'Мампар', 'Mampar', 'Mampar (noodle soup)', 100, 5, 4, 11, 400, 'p', 'soup'],
    ['chick_soup', 'Суп куриный с лапшой', 'Tovuqli lapsha sho‘rva', 'Chicken noodle soup', 45, 3, 1.5, 5, 400, 'p', 'soup'],
    ['borsch', 'Борщ', 'Borshch', 'Borscht', 50, 1.6, 2.6, 5, 400, 'p', 'soup'],
    ['pelmeni', 'Пельмени', 'Pelmen', 'Pelmeni', 250, 11, 12, 25, 250, 'p', 'soup'],
    // ---------- крупы, хлеб, гарниры ----------
    ['rice_dry', 'Рис (сухой)', 'Guruch (quruq)', 'Rice, dry', 344, 6.7, 0.7, 78.9, 70, 'p', 'grain'],
    ['rice', 'Рис отварной', 'Qaynatilgan guruch', 'Rice, boiled', 116, 2.2, 0.5, 24.9, 180, 'p', 'grain'],
    ['buck_dry', 'Гречка (сухая)', 'Grechka (quruq)', 'Buckwheat, dry', 343, 12.6, 3.3, 62.1, 70, 'p', 'grain'],
    ['buck', 'Гречка отварная', 'Qaynatilgan grechka', 'Buckwheat, boiled', 110, 4.2, 1.1, 21.3, 180, 'p', 'grain'],
    ['oats', 'Овсяные хлопья', 'Suli yormasi', 'Rolled oats', 352, 12.3, 6.1, 59.5, 50, 'p', 'grain'],
    ['oat_water', 'Овсяная каша на воде', 'Suvda suli bo‘tqasi', 'Oatmeal with water', 88, 3, 1.7, 15, 250, 'p', 'grain'],
    ['oat_milk', 'Овсяная каша на молоке', 'Sutli suli bo‘tqasi', 'Oatmeal with milk', 102, 3.2, 4.1, 14.2, 250, 'p', 'grain'],
    ['pasta_dry', 'Макароны (сухие)', 'Makaron (quruq)', 'Pasta, dry', 344, 10.4, 1.1, 69.7, 80, 'p', 'grain'],
    ['pasta', 'Макароны отварные', 'Qaynatilgan makaron', 'Pasta, boiled', 112, 3.5, 0.4, 23.2, 200, 'p', 'grain'],
    ['bulgur_dry', 'Булгур (сухой)', 'Bulg‘ur (quruq)', 'Bulgur, dry', 342, 12.3, 1.3, 63, 70, 'p', 'grain'],
    ['bulgur', 'Булгур отварной', 'Qaynatilgan bulg‘ur', 'Bulgur, boiled', 83, 3.1, 0.2, 18.6, 180, 'p', 'grain'],
    ['bread', 'Хлеб белый', 'Oq non (g‘isht non)', 'White bread', 265, 8, 3.2, 49, 30, 'sl', 'grain'],
    ['rye', 'Хлеб ржаной', 'Qora non', 'Rye bread', 210, 6.6, 1.2, 42, 30, 'sl', 'grain'],
    ['lavash', 'Лаваш', 'Lavash', 'Lavash', 236, 7.9, 1, 47.6, 60, 'pc', 'grain'],
    ['potato', 'Картофель отварной', 'Qaynatilgan kartoshka', 'Boiled potatoes', 82, 2, 0.4, 16.7, 200, 'p', 'grain'],
    ['mash_pot', 'Картофельное пюре', 'Kartoshka pyuresi', 'Mashed potatoes', 106, 2.5, 4.2, 14.7, 200, 'p', 'grain'],
    ['mung', 'Маш отварной', 'Qaynatilgan mosh', 'Mung beans, boiled', 105, 7, 0.4, 19, 150, 'p', 'grain'],
    ['chickpea', 'Нут отварной', 'Qaynatilgan no‘xat', 'Chickpeas, boiled', 164, 8.9, 2.6, 27.4, 150, 'p', 'grain'],
    ['beans', 'Фасоль отварная', 'Qaynatilgan loviya', 'Beans, boiled', 127, 8.7, 0.5, 22.8, 150, 'p', 'grain'],
    ['lentils', 'Чечевица отварная', 'Qaynatilgan yasmiq', 'Lentils, boiled', 116, 9, 0.4, 20, 150, 'p', 'grain'],
    ['blini', 'Блины', 'Blin', 'Pancakes (blini)', 230, 6, 9, 30, 50, 'pc', 'grain'],
    ['syrniki', 'Сырники', 'Sirniki', 'Syrniki (cottage cheese pancakes)', 220, 15, 10, 17, 60, 'pc', 'grain'],
    // ---------- мясо, рыба, яйца ----------
    ['chick_breast', 'Куриная грудка (готовая)', 'Tovuq to‘shi (pishgan)', 'Chicken breast, cooked', 160, 31, 3.6, 0, 150, 'p', 'meat'],
    ['chick_fillet', 'Куриное филе (сырое)', 'Tovuq filesi (xom)', 'Chicken fillet, raw', 113, 23.6, 1.9, 0.4, 150, 'p', 'meat'],
    ['chick_thigh', 'Куриное бедро без кожи (готовое)', 'Tovuq soni, terisiz (pishgan)', 'Chicken thigh, skinless, cooked', 200, 25, 11, 0, 150, 'p', 'meat'],
    ['chick_fried', 'Курица жареная с кожей', 'Terili qovurilgan tovuq', 'Fried chicken with skin', 240, 24, 16, 0, 150, 'p', 'meat'],
    ['turkey', 'Филе индейки (сырое)', 'Kurka filesi (xom)', 'Turkey fillet, raw', 114, 23.7, 1.5, 0, 150, 'p', 'meat'],
    ['beef', 'Говядина отварная', 'Qaynatilgan mol go‘shti', 'Beef, boiled', 220, 26, 13, 0, 120, 'p', 'meat'],
    ['beef_raw', 'Говядина (сырая мякоть)', 'Mol go‘shti (xom)', 'Beef, raw', 158, 20, 8.5, 0, 150, 'p', 'meat'],
    ['lamb', 'Баранина отварная', 'Qaynatilgan qo‘y go‘shti', 'Lamb, boiled', 290, 22, 22, 0, 120, 'p', 'meat'],
    ['cutlet', 'Котлета говяжья', 'Mol go‘shtidan kotlet', 'Beef cutlet', 220, 15, 15, 8, 90, 'pc', 'meat'],
    ['liver', 'Печень говяжья жареная', 'Qovurilgan mol jigari', 'Beef liver, fried', 199, 22.9, 10.2, 3.9, 100, 'p', 'meat'],
    ['sausage', 'Колбаса варёная', 'Qaynatma kolbasa', 'Bologna sausage', 257, 12, 22, 1.5, 30, 'sl', 'meat'],
    ['frank', 'Сосиска', 'Sosiska', 'Frankfurter', 266, 11, 24, 1.6, 50, 'pc', 'meat'],
    ['salmon', 'Лосось', 'Losos', 'Salmon', 208, 20, 13, 0, 150, 'p', 'meat'],
    ['hake', 'Хек отварной', 'Qaynatilgan xek', 'Hake, boiled', 95, 18, 2.3, 0, 150, 'p', 'meat'],
    ['tuna', 'Тунец в собственном соку', 'O‘z sharbatidagi tunets', 'Tuna in water', 96, 21, 1, 0, 185, 'can', 'meat'],
    ['herring', 'Сельдь солёная', 'Tuzlangan seld', 'Salted herring', 217, 19.8, 15.4, 0, 60, 'p', 'meat'],
    ['egg', 'Яйцо', 'Tuxum', 'Egg', 157, 12.7, 11.5, 0.7, 55, 'pc', 'meat'],
    ['egg_fried', 'Яичница', 'Qovurilgan tuxum', 'Fried eggs', 196, 13.6, 15, 0.9, 110, 'p', 'meat'],
    ['omelet', 'Омлет', 'Omlet', 'Omelette', 184, 9.6, 15.4, 1.9, 150, 'p', 'meat'],
    // ---------- молочное ----------
    ['milk', 'Молоко 2,5%', 'Sut 2,5%', 'Milk 2.5%', 52, 2.8, 2.5, 4.7, 250, 'gl', 'dairy'],
    ['kefir', 'Кефир или катык 2,5%', 'Kefir yoki qatiq 2,5%', 'Kefir or katyk 2.5%', 51, 2.9, 2.5, 4, 250, 'gl', 'dairy'],
    ['tvorog0', 'Творог 0%', 'Tvorog 0%', 'Cottage cheese 0%', 71, 16.5, 0, 1.3, 150, 'p', 'dairy'],
    ['tvorog5', 'Творог 5%', 'Tvorog 5%', 'Cottage cheese 5%', 121, 17.2, 5, 1.8, 150, 'p', 'dairy'],
    ['tvorog9', 'Творог 9%', 'Tvorog 9%', 'Cottage cheese 9%', 159, 16.7, 9, 2, 150, 'p', 'dairy'],
    ['smetana', 'Сметана 15%', 'Smetana 15%', 'Sour cream 15%', 162, 2.6, 15, 3, 20, 'tb', 'dairy'],
    ['cheese', 'Сыр твёрдый', 'Qattiq pishloq', 'Hard cheese', 360, 24, 29.5, 0, 20, 'sl', 'dairy'],
    ['brynza', 'Брынза', 'Brinza', 'Brynza (feta-type cheese)', 260, 17.9, 20.1, 0.4, 30, 'pce', 'dairy'],
    ['yogurt', 'Йогурт натуральный', 'Tabiiy yogurt', 'Plain yogurt', 60, 4, 2.5, 5, 150, 'p', 'dairy'],
    ['yogurt_fr', 'Йогурт фруктовый', 'Mevali yogurt', 'Fruit yogurt', 85, 3, 2.5, 12.5, 130, 'p', 'dairy'],
    ['butter', 'Масло сливочное', 'Sariyog‘', 'Butter', 748, 0.5, 82.5, 0.8, 10, 'ts', 'dairy'],
    ['icecream', 'Мороженое пломбир', 'Plombir muzqaymoq', 'Ice cream', 232, 3.2, 15, 20.8, 80, 'p', 'dairy'],
    // ---------- овощи ----------
    ['tomato', 'Помидор', 'Pomidor', 'Tomato', 20, 1.1, 0.2, 3.7, 120, 'pc', 'veg'],
    ['cucumber', 'Огурец', 'Bodring', 'Cucumber', 15, 0.8, 0.1, 2.8, 100, 'pc', 'veg'],
    ['carrot', 'Морковь', 'Sabzi', 'Carrot', 35, 1.3, 0.1, 6.9, 80, 'pc', 'veg'],
    ['cabbage', 'Капуста', 'Karam', 'Cabbage', 28, 1.8, 0.1, 4.7, 100, 'p', 'veg'],
    ['onion', 'Лук', 'Piyoz', 'Onion', 41, 1.4, 0.2, 8.2, 80, 'pc', 'veg'],
    ['pepper', 'Перец болгарский', 'Bolgar qalampiri', 'Bell pepper', 27, 1.3, 0, 5.3, 120, 'pc', 'veg'],
    ['zucchini', 'Кабачок', 'Kabachok', 'Zucchini', 24, 0.6, 0.3, 4.6, 150, 'p', 'veg'],
    ['radish', 'Зелёная редька', 'Ko‘k turp', 'Green radish', 32, 2, 0.2, 6.5, 100, 'p', 'veg'],
    ['greens', 'Зелень', 'Ko‘kat', 'Fresh herbs', 40, 3, 0.5, 6, 20, 'p', 'veg'],
    ['beet', 'Свёкла отварная', 'Qaynatilgan lavlagi', 'Beetroot, boiled', 49, 1.8, 0.1, 10.8, 100, 'p', 'veg'],
    ['eggplant', 'Баклажан', 'Baqlajon', 'Eggplant', 24, 1.2, 0.1, 4.5, 150, 'p', 'veg'],
    ['broccoli', 'Брокколи', 'Brokkoli', 'Broccoli', 34, 2.8, 0.4, 6.6, 100, 'p', 'veg'],
    ['cauli', 'Цветная капуста', 'Gulkaram', 'Cauliflower', 30, 2.5, 0.3, 4.2, 100, 'p', 'veg'],
    ['pumpkin', 'Тыква', 'Qovoq', 'Pumpkin', 26, 1, 0.1, 6.5, 150, 'p', 'veg'],
    ['mushroom', 'Шампиньоны', 'Shampinyon', 'Mushrooms', 27, 4.3, 1, 0.1, 100, 'p', 'veg'],
    ['corn', 'Кукуруза варёная', 'Qaynatilgan makkajo‘xori', 'Corn on the cob', 96, 3.4, 1.5, 21, 150, 'pc', 'veg'],
    ['peas', 'Горошек зелёный', 'Ko‘k no‘xat', 'Green peas', 73, 5, 0.2, 13.8, 80, 'p', 'veg'],
    ['salad_oil', 'Салат из свежих овощей с маслом', 'Yog‘li yangi sabzavot salati', 'Fresh vegetable salad with oil', 70, 1, 5, 5, 150, 'p', 'veg'],
    ['olivye', 'Салат оливье', 'Olivye salati', 'Olivier salad', 190, 5, 15, 9, 200, 'p', 'veg'],
    // ---------- фрукты и ягоды ----------
    ['apple', 'Яблоко', 'Olma', 'Apple', 47, 0.4, 0.4, 9.8, 180, 'pc', 'fruit'],
    ['banana', 'Банан', 'Banan', 'Banana', 96, 1.5, 0.2, 21.8, 120, 'pc', 'fruit'],
    ['orange', 'Апельсин', 'Apelsin', 'Orange', 43, 0.9, 0.2, 8.1, 160, 'pc', 'fruit'],
    ['mandarin', 'Мандарин', 'Mandarin', 'Tangerine', 38, 0.8, 0.2, 7.5, 80, 'pc', 'fruit'],
    ['pear', 'Груша', 'Nok', 'Pear', 47, 0.4, 0.3, 10.3, 170, 'pc', 'fruit'],
    ['grapes', 'Виноград', 'Uzum', 'Grapes', 72, 0.6, 0.6, 15.4, 150, 'p', 'fruit'],
    ['watermelon', 'Арбуз', 'Tarvuz', 'Watermelon', 27, 0.6, 0.1, 5.8, 300, 'sl', 'fruit'],
    ['melon', 'Дыня', 'Qovun', 'Melon', 35, 0.6, 0.3, 7.4, 250, 'sl', 'fruit'],
    ['persimmon', 'Хурма', 'Xurmo', 'Persimmon', 67, 0.5, 0.4, 15.3, 150, 'pc', 'fruit'],
    ['pomegranate', 'Гранат', 'Anor', 'Pomegranate', 72, 0.7, 0.6, 14.5, 200, 'pc', 'fruit'],
    ['peach', 'Персик', 'Shaftoli', 'Peach', 45, 0.9, 0.1, 9.5, 150, 'pc', 'fruit'],
    ['apricot', 'Абрикос', 'O‘rik', 'Apricot', 44, 0.9, 0.1, 9, 40, 'pc', 'fruit'],
    ['cherry', 'Черешня', 'Gilos', 'Sweet cherries', 52, 1.1, 0.4, 10.6, 100, 'hd', 'fruit'],
    ['strawberry', 'Клубника', 'Qulupnay', 'Strawberries', 33, 0.7, 0.3, 7.7, 150, 'p', 'fruit'],
    ['fig', 'Инжир', 'Anjir', 'Figs', 74, 0.8, 0.3, 19.2, 50, 'pc', 'fruit'],
    ['kiwi', 'Киви', 'Kivi', 'Kiwi', 61, 1.1, 0.5, 14.7, 75, 'pc', 'fruit'],
    // ---------- орехи и сухофрукты ----------
    ['raisins', 'Изюм', 'Mayiz', 'Raisins', 264, 2.9, 0.6, 66, 30, 'hd', 'nuts'],
    ['dried_apr', 'Курага', 'Quritilgan o‘rik', 'Dried apricots', 232, 5.2, 0.3, 51, 30, 'hd', 'nuts'],
    ['prunes', 'Чернослив', 'Olxo‘ri qoqi', 'Prunes', 240, 2.2, 0.4, 63.9, 30, 'hd', 'nuts'],
    ['dates', 'Финики', 'Finik', 'Dates', 282, 2.5, 0.4, 75, 30, 'hd', 'nuts'],
    ['walnut', 'Грецкий орех', 'Yong‘oq', 'Walnuts', 654, 15.2, 65.2, 7, 30, 'hd', 'nuts'],
    ['almond', 'Миндаль', 'Bodom', 'Almonds', 579, 21.2, 49.9, 21.6, 30, 'hd', 'nuts'],
    ['peanut', 'Арахис', 'Yeryong‘oq', 'Peanuts', 567, 25.8, 49.2, 16.1, 30, 'hd', 'nuts'],
    ['hazelnut', 'Фундук', 'O‘rmon yong‘og‘i', 'Hazelnuts', 628, 15, 61, 17, 30, 'hd', 'nuts'],
    ['pistachio', 'Фисташки', 'Pista', 'Pistachios', 560, 20, 45, 28, 30, 'hd', 'nuts'],
    ['seeds', 'Семечки подсолнечника', 'Kungaboqar urug‘i', 'Sunflower seeds', 584, 20.8, 51.5, 20, 30, 'hd', 'nuts'],
    ['pbutter', 'Арахисовая паста', 'Yeryong‘oq pastasi', 'Peanut butter', 588, 25, 50, 20, 20, 'tb', 'nuts'],
    // ---------- фастфуд и выпечка ----------
    ['pizza', 'Пицца', 'Pitsa', 'Pizza', 266, 11.4, 9.7, 33.3, 120, 'pce', 'fast'],
    ['burger', 'Бургер', 'Burger', 'Burger', 250, 12, 12, 24, 220, 'pc', 'fast'],
    ['shawarma', 'Шаурма', 'Shaurma', 'Shawarma', 200, 10, 9, 19, 350, 'pc', 'fast'],
    ['hotdog', 'Хот-дог', 'Xot-dog', 'Hot dog', 250, 9.5, 13.5, 23, 150, 'pc', 'fast'],
    ['fries', 'Картофель фри', 'Kartoshka fri', 'French fries', 312, 3.4, 15, 41, 120, 'p', 'fast'],
    ['nuggets', 'Наггетсы', 'Naggets', 'Chicken nuggets', 296, 15, 18, 17, 100, 'p', 'fast'],
    ['cheburek', 'Чебурек', 'Cheburek', 'Cheburek', 290, 9, 17, 25, 130, 'pc', 'fast'],
    ['croissant', 'Круассан', 'Kruassan', 'Croissant', 406, 8.2, 21, 45.8, 60, 'pc', 'fast'],
    ['cake', 'Торт', 'Tort', 'Cake', 350, 4.5, 17, 46, 100, 'pce', 'fast'],
    ['cookies', 'Печенье', 'Pechenye', 'Cookies', 417, 7.5, 11.8, 74.4, 30, 'p', 'fast'],
    // ---------- сладкое, масла, соусы ----------
    ['sugar', 'Сахар', 'Shakar', 'Sugar', 399, 0, 0, 99.8, 5, 'ts', 'sweet'],
    ['honey', 'Мёд', 'Asal', 'Honey', 304, 0.8, 0, 81.5, 10, 'ts', 'sweet'],
    ['jam', 'Варенье', 'Murabbo', 'Jam', 265, 0.3, 0.1, 65, 20, 'tb', 'sweet'],
    ['choc_milk', 'Шоколад молочный', 'Sutli shokolad', 'Milk chocolate', 535, 7.6, 29.7, 59.4, 20, 'bar', 'sweet'],
    ['choc_dark', 'Шоколад горький 70%', 'Achchiq shokolad 70%', 'Dark chocolate 70%', 598, 7.8, 42.6, 45.9, 20, 'bar', 'sweet'],
    ['oil', 'Масло растительное', 'O‘simlik yog‘i', 'Vegetable oil', 899, 0, 99.9, 0, 10, 'tb', 'sweet'],
    ['mayo', 'Майонез', 'Mayonez', 'Mayonnaise', 627, 0.4, 67, 3.9, 15, 'tb', 'sweet'],
    ['ketchup', 'Кетчуп', 'Ketchup', 'Ketchup', 100, 1.8, 0.1, 23, 15, 'tb', 'sweet'],
    // ---------- напитки ----------
    ['tea_green', 'Чай зелёный без сахара', 'Ko‘k choy, shakarsiz', 'Green tea, no sugar', 1, 0, 0, 0.2, 250, 'cup', 'drink'],
    ['tea_black', 'Чай чёрный без сахара', 'Qora choy, shakarsiz', 'Black tea, no sugar', 1, 0, 0, 0.3, 250, 'cup', 'drink'],
    ['coffee', 'Кофе чёрный', 'Qora qahva', 'Black coffee', 2, 0.2, 0, 0.3, 200, 'cup', 'drink'],
    ['cappuccino', 'Капучино', 'Kapuchino', 'Cappuccino', 50, 2.8, 2.5, 4, 250, 'cup', 'drink'],
    ['latte', 'Латте', 'Latte', 'Latte', 55, 2.9, 2.7, 4.6, 300, 'cup', 'drink'],
    ['cola', 'Кола', 'Kola', 'Cola', 42, 0, 0, 10.6, 330, 'can', 'drink'],
    ['cola_zero', 'Кола без сахара', 'Shakarsiz kola', 'Sugar-free cola', 0.3, 0, 0, 0, 330, 'can', 'drink'],
    ['juice', 'Сок апельсиновый', 'Apelsin sharbati', 'Orange juice', 45, 0.7, 0.2, 10, 250, 'gl', 'drink'],
    ['kompot', 'Компот', 'Kompot', 'Kompot (fruit drink)', 60, 0.2, 0, 14, 250, 'gl', 'drink'],
    ['beer', 'Пиво', 'Pivo', 'Beer', 43, 0.5, 0, 3.6, 500, 'btl', 'drink'],
    ['wine', 'Вино сухое', 'Quruq vino', 'Dry wine', 75, 0.1, 0, 2.6, 150, 'gl', 'drink'],
    ['vodka', 'Водка', 'Aroq', 'Vodka', 235, 0, 0, 0.1, 50, 'sh', 'drink'],
    // ---------- спортпит ----------
    ['whey', 'Протеин (порошок)', 'Protein kukuni', 'Protein powder', 380, 75, 6, 8, 30, 'sc', 'sport'],
    ['pbar', 'Протеиновый батончик', 'Protein batonchigi', 'Protein bar', 350, 30, 10, 35, 50, 'pc', 'sport'],
  ];
  const FOODS = F.map(([id, ru, uz, en, kcal, p, f, c, portion, unit, cat]) => ({ id, ru, uz, en, kcal, p, f, c, portion, unit, cat }));
  const FOOD = new Map(FOODS.map((x) => [x.id, x]));

  /* Упражнения. kind: base — многосуставное (отдых 2–4 мин, шаг +2,5 кг, 6–10 повторов), iso — изоляция (1–2 мин, +1 кг,
     10–15 повторов), bw — с весом тела (bw — доля веса тела в объёме; добавочный вес — в поле «кг»). */
  const MUSCLES = { chest: 'Грудь', back: 'Спина', legs: 'Ноги', shoulders: 'Плечи', arms: 'Руки', core: 'Пресс' };
  const E = [
    ['bench', 'Жим штанги лёжа', 'Shtangani yotib ko‘tarish', 'Barbell bench press', 'base', 'chest'],
    ['db_bench', 'Жим гантелей лёжа', 'Gantelni yotib ko‘tarish', 'Dumbbell bench press', 'base', 'chest'],
    ['incline', 'Жим на наклонной скамье', 'Qiya skameykada jim', 'Incline press', 'base', 'chest'],
    ['fly', 'Разведение гантелей лёжа', 'Gantellarni yotib yoyish', 'Dumbbell fly', 'iso', 'chest'],
    ['pushup', 'Отжимания', 'Yerdan otjimaniya', 'Push-ups', 'bw', 'chest', 0.65],
    ['dips', 'Отжимания на брусьях', 'Brusda otjimaniya', 'Dips', 'bw', 'chest', 1],
    ['pullup', 'Подтягивания', 'Turnikda tortilish', 'Pull-ups', 'bw', 'back', 1],
    ['latpull', 'Тяга верхнего блока', 'Yuqori blokni tortish', 'Lat pulldown', 'base', 'back'],
    ['row', 'Тяга штанги в наклоне', 'Egilib shtanga tortish', 'Barbell row', 'base', 'back'],
    ['db_row', 'Тяга гантели одной рукой', 'Bir qo‘l bilan gantel tortish', 'One-arm dumbbell row', 'base', 'back'],
    ['cable_row', 'Тяга горизонтального блока', 'Gorizontal blokni tortish', 'Seated cable row', 'base', 'back'],
    ['deadlift', 'Становая тяга', 'Stanovoy tortish', 'Deadlift', 'base', 'back'],
    ['hyper', 'Гиперэкстензия', 'Giperekstenziya', 'Back extension', 'bw', 'back', 0.5],
    ['squat', 'Приседания со штангой', 'Shtanga bilan o‘tirib turish', 'Barbell squat', 'base', 'legs'],
    ['legpress', 'Жим ногами', 'Oyoq bilan jim', 'Leg press', 'base', 'legs'],
    ['lunge', 'Выпады с гантелями', 'Gantel bilan hamla', 'Dumbbell lunges', 'base', 'legs'],
    ['rdl', 'Румынская тяга', 'Rumincha tortish', 'Romanian deadlift', 'base', 'legs'],
    ['hipthrust', 'Ягодичный мост со штангой', 'Shtanga bilan dumba ko‘prigi', 'Barbell hip thrust', 'base', 'legs'],
    ['legext', 'Разгибание ног в тренажёре', 'Trenajyorda oyoq yozish', 'Leg extension', 'iso', 'legs'],
    ['legcurl', 'Сгибание ног в тренажёре', 'Trenajyorda oyoq bukish', 'Leg curl', 'iso', 'legs'],
    ['calf', 'Подъём на носки', 'Oyoq uchida ko‘tarilish', 'Calf raise', 'iso', 'legs'],
    ['bw_squat', 'Приседания без веса', 'Og‘irliksiz o‘tirib turish', 'Bodyweight squats', 'bw', 'legs', 0.7],
    ['ohp', 'Жим штанги стоя', 'Tik turib shtanga ko‘tarish', 'Overhead press', 'base', 'shoulders'],
    ['db_press', 'Жим гантелей сидя', 'O‘tirib gantel ko‘tarish', 'Seated dumbbell press', 'base', 'shoulders'],
    ['lateral', 'Махи гантелями в стороны', 'Gantelni yonga ko‘tarish', 'Lateral raise', 'iso', 'shoulders'],
    ['facepull', 'Тяга каната к лицу', 'Arqonni yuzga tortish', 'Face pull', 'iso', 'shoulders'],
    ['curl', 'Подъём штанги на бицепс', 'Bitsepsga shtanga ko‘tarish', 'Barbell curl', 'iso', 'arms'],
    ['db_curl', 'Подъём гантелей на бицепс', 'Bitsepsga gantel ko‘tarish', 'Dumbbell curl', 'iso', 'arms'],
    ['hammer', 'Молотки', 'Bolg‘a mashqi', 'Hammer curl', 'iso', 'arms'],
    ['french', 'Французский жим', 'Fransuzcha jim', 'Skull crusher', 'iso', 'arms'],
    ['pushdown', 'Разгибание рук на блоке', 'Blokda qo‘l yozish', 'Triceps pushdown', 'iso', 'arms'],
    ['crunch', 'Скручивания', 'Qorin pressi', 'Crunches', 'bw', 'core', 0.3],
    ['legraise', 'Подъём ног в висе', 'Osilib oyoq ko‘tarish', 'Hanging leg raise', 'bw', 'core', 0.35],
    // 1.41.0 — для дома и при ограничениях
    ['goblet', 'Гоблет-присед с гантелью', 'Gantel bilan goblet-o‘tirish', 'Goblet squat', 'base', 'legs'],
    ['db_rdl', 'Румынская тяга с гантелями', 'Gantel bilan rumincha tortish', 'Dumbbell Romanian deadlift', 'base', 'legs'],
    ['split', 'Болгарские выпады', 'Bolgarcha hamla', 'Bulgarian split squat', 'base', 'legs'],
    ['bridge', 'Ягодичный мост', 'Dumba ko‘prigi', 'Glute bridge', 'bw', 'legs', 0.5],
    ['rev_lunge', 'Выпады назад', 'Orqaga hamla', 'Reverse lunges', 'bw', 'legs', 0.6],
    ['knee_push', 'Отжимания с колен', 'Tizzadan otjimaniya', 'Knee push-ups', 'bw', 'chest', 0.5],
    ['inv_row', 'Австралийские подтягивания', 'Avstraliyacha tortilish', 'Inverted row', 'bw', 'back', 0.6],
    ['superman', 'Супермен', 'Supermen', 'Superman', 'bw', 'back', 0.3],
    ['pike', 'Отжимания пайк', 'Payk otjimaniya', 'Pike push-ups', 'bw', 'shoulders', 0.5],
    ['rev_fly', 'Разведение гантелей в наклоне', 'Egilib gantellarni yoyish', 'Bent-over reverse fly', 'iso', 'shoulders'],
    ['bench_dip', 'Обратные отжимания от скамьи', 'Skameykadan teskari otjimaniya', 'Bench dips', 'bw', 'arms', 0.5],
    ['db_ext', 'Разгибание руки с гантелью из-за головы', 'Boshning orqasidan gantel bilan qo‘l yozish', 'Overhead dumbbell extension', 'iso', 'arms'],
    ['deadbug', 'Мёртвый жук', 'Dead bug mashqi', 'Dead bug', 'bw', 'core', 0.2],
  ];
  /* Для программы: движение, что нужно (bar — штанга, mach — тренажёр или блок, pull — турник или брусья, db — гантели,
     bw — ничего) и чего избегать при ограничениях (k — колени, b — спина, s — плечи). */
  const META = {
    bench: ['hpush', 'bar', 's'], db_bench: ['hpush', 'db', ''], incline: ['ipush', 'bar', 's'], fly: ['chest_iso', 'db', 's'], pushup: ['hpush', 'bw', ''],
    knee_push: ['hpush', 'bw', ''], dips: ['dip', 'pull', 's'], pullup: ['vpull', 'pull', ''], latpull: ['vpull', 'mach', ''], row: ['hpull', 'bar', 'b'],
    db_row: ['hpull', 'db', ''], cable_row: ['hpull', 'mach', ''], inv_row: ['hpull', 'bw', ''], deadlift: ['hinge', 'bar', 'b'], hyper: ['backext', 'mach', 'b'],
    superman: ['backext', 'bw', ''], squat: ['squat', 'bar', 'kb'], legpress: ['squat', 'mach', 'k'], goblet: ['squat', 'db', 'k'], bw_squat: ['squat', 'bw', 'k'],
    lunge: ['lunge', 'db', 'k'], split: ['lunge', 'db', 'k'], rev_lunge: ['lunge', 'bw', 'k'], rdl: ['hinge', 'bar', 'b'], db_rdl: ['hinge', 'db', 'b'],
    hipthrust: ['glute', 'bar', ''], bridge: ['glute', 'bw', ''], legext: ['quad', 'mach', 'k'], legcurl: ['ham', 'mach', ''], calf: ['calf', 'bw', ''],
    ohp: ['vpush', 'bar', 'sb'], db_press: ['vpush', 'db', 's'], pike: ['vpush', 'bw', 's'], lateral: ['side', 'db', ''], facepull: ['rear', 'mach', ''],
    rev_fly: ['rear', 'db', ''], curl: ['bi', 'bar', ''], db_curl: ['bi', 'db', ''], hammer: ['bi', 'db', ''], french: ['tri', 'bar', ''], pushdown: ['tri', 'mach', ''],
    db_ext: ['tri', 'db', 's'], bench_dip: ['tri', 'bw', 's'], crunch: ['core', 'bw', 'b'], legraise: ['core', 'pull', 'b'], deadbug: ['core', 'bw', ''],
  };
  const EXERCISES = E.map(([id, ru, uz, en, kind, muscle, bw]) => { const [pat, eq, avoid] = META[id] || ['', 'bw', '']; return { id, ru, uz, en, kind, muscle, bw: bw || 0, pat, eq, avoid }; });
  const EX_ID = new Map(EXERCISES.map((x) => [x.id, x]));
  const EX = new Map(EXERCISES.map((x) => [x.ru, x]));

  /* Забавный факт про поднятый объём: с чем сравнить. Каждая тренировка — новая тема. kg — вес одной штуки, примерно. */
  const FACTS = [
    ['piano', 'концертный рояль', 'konsert royali', 'concert grand piano', 480],
    ['camel', 'верблюд', 'tuya', 'camel', 500],
    ['cobalt', 'Chevrolet Cobalt', 'Chevrolet Cobalt', 'Chevrolet Cobalt', 1180],
    ['damas', 'Damas', 'Damas', 'Damas minivan', 800],
    ['watermelon', 'узбекский арбуз', 'o‘zbek tarvuzi', 'Uzbek watermelon', 8],
    ['melon', 'дыня-торпеда', 'torpeda qovun', 'torpedo melon', 5],
    ['non', 'лепёшка нон', 'non', 'non flatbread', 0.4],
    ['kazan', 'казан плова на 100 гостей', '100 kishilik osh qozoni', 'pilaf cauldron for 100 guests', 60],
    ['elephant', 'африканский слон', 'Afrika fili', 'African elephant', 6000],
    ['bear', 'белый медведь', 'oq ayiq', 'polar bear', 450],
    ['horse', 'лошадь', 'ot', 'horse', 500],
    ['cow', 'корова', 'sigir', 'cow', 600],
    ['lion', 'лев', 'sher', 'lion', 190],
    ['tiger', 'амурский тигр', 'Amur yo‘lbarsi', 'Siberian tiger', 220],
    ['whale', 'синий кит', 'ko‘k kit', 'blue whale', 150000],
    ['bus', 'городской автобус', 'shahar avtobusi', 'city bus', 11000],
    ['cement', 'мешок цемента', 'sement qopi', 'bag of cement', 50],
    ['fridge', 'холодильник', 'muzlatgich', 'refrigerator', 70],
    ['washer', 'стиральная машина', 'kir yuvish mashinasi', 'washing machine', 65],
    ['tire', 'колесо грузовика', 'yuk mashinasi g‘ildiragi', 'truck tyre', 60],
    ['gorilla', 'горилла', 'gorilla', 'gorilla', 160],
    ['ostrich', 'страус', 'tuyaqush', 'ostrich', 120],
    ['moped', 'мопед', 'moped', 'moped', 80],
    ['iphone', 'смартфон', 'smartfon', 'smartphone', 0.2],
    ['sumo', 'борец сумо', 'sumo kurashchisi', 'sumo wrestler', 150],
    ['rhino', 'носорог', 'karkidon', 'rhino', 2300],
    ['hippo', 'бегемот', 'begemot', 'hippo', 1500],
    ['giraffe', 'жираф', 'jirafa', 'giraffe', 1200],
  ].map(([id, ru, uz, en, kg]) => ({ id, ru, uz, en, kg }));

  /* ---------- расчёты ---------- */
  const STEPS = [['lt5', 'меньше 5 000'], ['5to8', '5 000–8 000'], ['8to12', '8 000–12 000'], ['gt12', 'больше 12 000']];
  const TRAIN = [['0', 'не тренируюсь'], ['1-2', '1–2 раза'], ['3-4', '3–4 раза'], ['5+', '5 и больше']];
  /** Активность для формулы (min, low, mid, high, max — как в карточке клиента) по шагам и тренировкам в неделю. */
  function actOf(steps, train) {
    const s = Math.max(0, STEPS.findIndex(([k]) => k === steps)), t = Math.max(0, TRAIN.findIndex(([k]) => k === train));
    return ['min', 'low', 'low', 'mid', 'mid', 'high', 'max'][s + t];
  }
  const ACT_K = { min: 1.2, low: 1.375, mid: 1.55, high: 1.725, max: 1.9 };
  /** Белок: 1,8–2 г на кг желаемого веса (если не указан — текущего). */
  function protein(targetKg) { const w = +targetKg; return w > 0 ? [Math.round(w * 1.8), Math.round(w * 2)] : null; }
  const r1 = (v) => Math.round(v * 10) / 10;
  /** КБЖУ порции продукта из базы на grams граммов. */
  function ofFood(food, grams) { const k = (+grams || 0) / 100; return { kcal: Math.round(food.kcal * k), p: r1(food.p * k), f: r1(food.f * k), c: r1(food.c * k) }; }
  /** Оценка 1ПМ по Эпли — чтобы сравнивать подходы с разными весом и повторами. */
  const e1rm = (kg, reps) => (+kg > 0 ? +kg * (1 + Math.min(+reps, 30) / 30) : 0);
  /** Вес снаряда в объёме: для упражнений с весом тела — доля веса тела плюс добавочный вес. */
  const loadOf = (ex, kg, bodyKg) => { const x = EX.get(ex); return x && x.kind === 'bw' ? (+bodyKg > 0 ? x.bw * bodyKg : 0) + (+kg || 0) : +kg || 0; };
  /** Объём тренировки: сумма «вес × повторы» по всем подходам. */
  const volume = (sets, bodyKg) => Math.round(sets.reduce((a, s) => a + loadOf(s.ex, s.kg, bodyKg) * s.reps, 0));
  /** Отдых между подходами, секунды: база 2–4 мин (по умолчанию 3), изоляция 1–2 мин (1,5), с весом тела — 2, пресс — 1. */
  function restOf(ex) { const x = EX.get(ex); if (!x) return 120; return x.kind === 'base' ? 180 : x.kind === 'iso' ? 90 : x.muscle === 'core' ? 60 : 120; }
  /** Цель на сегодня по прошлой тренировке (двойная прогрессия): добрал верх диапазона повторов — +вес и низ диапазона, иначе +1 повтор.
      last — подходы этого упражнения в прошлый раз [{kg, reps}]. */
  function nextTarget(ex, last, range) {
    if (!last || !last.length) return null;
    const x = EX.get(ex) || { kind: 'base' };
    const top = Math.max(...last.map((s) => +s.kg || 0));
    const reps = Math.max(...last.filter((s) => (+s.kg || 0) === top).map((s) => +s.reps));
    if (x.kind === 'bw' && !top) return { kg: 0, reps: reps + 1 };
    const [lo, hi] = range || (x.kind === 'iso' ? [10, 15] : x.kind === 'bw' ? [6, 12] : [6, 10]);
    const step = x.kind === 'iso' ? 1 : 2.5;
    if (reps >= hi) return { kg: r1(top + step), reps: lo, up: true };
    return { kg: top, reps: reps + 1 };
  }
  /** Тема забавного факта: ещё не встречалась (по кругу), и чтобы число вышло понятным — от 1 до 300 штук. */
  function pickFact(vol, used) {
    const seen = new Set(used || []);
    let pool = FACTS.filter((f) => !seen.has(f.id));
    if (!pool.length) { const recent = new Set((used || []).slice(-Math.floor(FACTS.length / 2))); pool = FACTS.filter((f) => !recent.has(f.id)); }
    if (!pool.length) pool = FACTS;
    return pool.find((f) => vol / f.kg >= 1 && vol / f.kg <= 300) || pool[0];
  }

  /* ---------- программа тренировок по опроснику ---------- */
  const LEVELS = [['new', 'Новичок', 'меньше 6 месяцев'], ['mid', 'Средний', 'от 6 месяцев до 2 лет'], ['pro', 'Опытный', 'больше 2 лет']];
  const PGOALS = [['fat', 'Похудеть и подтянуть тело'], ['muscle', 'Набрать мышцы и силу'], ['tone', 'Здоровье и тонус']];
  const PLACES = [['gym', 'В зале'], ['db', 'Дома с гантелями'], ['bw', 'Дома без инвентаря']];
  const MINUTES = [30, 45, 60, 90];
  const LIMITS = [['k', 'Колени'], ['b', 'Спина, поясница'], ['s', 'Плечи']];
  const EQ_OK = { gym: ['bar', 'mach', 'pull', 'db', 'bw'], db: ['db', 'bw'], bw: ['bw'] };
  /** Если движения нет в этом месте — чем заменить. */
  const FALLBACK = { vpull: ['hpull'], ipush: ['hpush'], dip: ['tri'], quad: ['squat', 'ham'], ham: ['glute'], chest_iso: ['hpush'], backext: ['glute'], rear: ['hpull'],
    bi: ['hpull'], side: ['vpush'], hinge: ['glute', 'ham'], squat: ['hinge', 'glute', 'ham'], lunge: ['glute', 'ham'], tri: ['hpush'] };
  const EQ_RANK = ['bar', 'mach', 'pull', 'db', 'bw'], EQ_RANK_NEW = ['mach', 'db', 'bar', 'pull', 'bw'];
  /** Дни: движение·вариант. Порядок — по важности: при коротком времени берём первые. */
  const TPL = {
    FA: ['Всё тело — 1', 'squat.0 hpush.0 vpull.0 glute.0 side.0 bi.0 core.0'],
    FB: ['Всё тело — 2', 'hinge.0 vpush.0 hpull.0 lunge.0 rear.0 tri.0 core.1'],
    FC: ['Всё тело — 3', 'squat.1 hpush.1 hpull.1 hinge.1 side.0 bi.1 calf.0'],
    UA: ['Верх тела — 1', 'hpush.0 hpull.0 vpush.0 vpull.0 side.0 bi.0 tri.0'],
    LA: ['Низ тела — 1', 'squat.0 hinge.0 lunge.0 ham.0 calf.0 core.0'],
    UB: ['Верх тела — 2', 'ipush.0 vpull.0 hpush.1 hpull.1 rear.0 tri.1 bi.1'],
    LB: ['Низ тела — 2', 'hinge.1 squat.1 glute.0 quad.0 calf.0 core.1'],
    PU: ['Жимы — грудь, плечи, трицепс', 'hpush.0 vpush.0 ipush.0 side.0 tri.0 chest_iso.0'],
    PL: ['Тяги — спина, бицепс', 'vpull.0 hpull.0 hpull.1 rear.0 bi.0 bi.1'],
    LG: ['Ноги и пресс', 'squat.0 hinge.0 lunge.0 ham.0 calf.0 core.0'],
  };
  const SPLIT = { 1: ['FA'], 2: ['FA', 'FB'], 3: ['FA', 'FB', 'FC'], 4: ['UA', 'LA', 'UB', 'LB'], 5: ['UA', 'LA', 'PU', 'PL', 'LG'], 6: ['PU', 'PL', 'LG', 'PU', 'PL', 'LG'] };
  const MAX_EX = { 30: 4, 45: 5, 60: 6, 90: 7 };
  /** Подходящие упражнения для движения: по месту и ограничениям; новичку — сначала тренажёры и гантели вместо штанги. */
  function candidates(pat, o) {
    const ok = EQ_OK[o.place] || EQ_OK.gym, lim = o.limits || [];
    let xs = EXERCISES.filter((x) => x.pat === pat && ok.includes(x.eq) && !lim.some((l) => x.avoid.includes(l)));
    const rank = o.level === 'new' && ['squat', 'hinge', 'hpull', 'vpull'].includes(pat) ? EQ_RANK_NEW : EQ_RANK;
    xs = xs.map((x, i) => [x, i]).sort((a, b) => rank.indexOf(a[0].eq) - rank.indexOf(b[0].eq) || a[1] - b[1]).map(([x]) => x); // сначала штанга и тренажёры, потом гантели и свой вес
    if (o.level === 'new') xs = xs.filter((x) => x.id !== 'deadlift'); // становая — после того, как поставлена техника румынской тяги
    if (pat === 'hpush') xs = o.level === 'new' && o.place === 'bw' ? [...xs.filter((x) => x.id === 'knee_push'), ...xs.filter((x) => x.id !== 'knee_push')] : xs.filter((x) => x.id !== 'knee_push');
    return xs;
  }
  /** Подходы и повторы: по уровню, цели и типу упражнения. */
  function dose(x, main, o) {
    const sets = o.level === 'new' ? (main ? 3 : 2) : o.level === 'pro' ? (main ? 4 : 3) : 3;
    const [lo, hi] = x.kind === 'iso' ? [10, 15] : x.eq === 'pull' ? [5, 12] : x.kind === 'bw' ? (o.level === 'new' ? [6, 12] : [8, 15]) : o.goal === 'muscle' ? [6, 10] : [8, 12];
    return { ex: x.ru, id: x.id, sets, lo, hi, rest: x.kind === 'base' ? (main ? 150 : 120) : x.kind === 'iso' ? 75 : x.muscle === 'core' ? 45 : 90 };
  }
  /**
   * Программа по ответам: o = { level, goal, place, minutes, limits: ['k','b','s'] }, n — тренировок в неделю (1–6).
   * Возвращает дни по порядку: [{ key, name, ex: [{ ex, id, sets, lo, hi, rest }] }] и советы.
   */
  function program(o, n) {
    n = Math.max(1, Math.min(6, n || 3));
    const max = MAX_EX[o.minutes] || 6, keys = SPLIT[n];
    const days = keys.map((k, i) => {
      const [name, spec] = TPL[k], used = new Set(), pats = {}, ex = [];
      const shift = (n === 6 && i >= 3) || (n === 5 && i >= 2) ? 1 : 0; // повтор тех же мышц на неделе — другие варианты упражнений
      for (const slot of spec.split(' ')) {
        if (ex.length >= max) break;
        const [pat, v0] = slot.split('.'), v = +v0 + shift;
        // нет подходящего (место, ограничения) — замена по цепочке; замена не повторяет движение, которое уже есть в этом дне
        for (const p of [pat, ...(FALLBACK[pat] || [])]) {
          if (p === pat ? pats[p] === 'f' : pats[p]) continue;
          const xs = candidates(p, o).filter((x) => !used.has(x.id));
          if (!xs.length) continue;
          const x = xs[v % xs.length]; used.add(x.id); pats[p] = p === pat ? 'x' : 'f';
          ex.push(dose(x, ex.length < 2 && x.kind === 'base', o));
          break;
        }
      }
      return { key: keys.length > 3 && n === 6 ? k + (i >= 3 ? '2' : '') : k, name, ex };
    });
    const tips = ['Разминка 5–10 минут: лёгкое кардио и 1–2 подхода первого упражнения с малым весом.'];
    if (o.goal === 'fat') tips.push('После силовой — 10–20 минут быстрой ходьбы. Худеем за счёт питания, тренировка сохраняет мышцы.');
    if (o.goal === 'muscle') tips.push('Мышцы растут при профиците калорий и белке 1,8–2 г на кг — следите за кольцами на главной.');
    if (o.level === 'new') tips.push('Первые 2 недели берите вес, с которым легко сделать на 3–4 повтора больше. Сначала техника.');
    if ((o.limits || []).length) tips.push('Упражнения с нагрузкой на больную зону убрали. Если появилась боль — остановитесь и посоветуйтесь с врачом.');
    return { days, tips };
  }

  const api = { UNITS, LIQUID, CATS, FOODS, FOOD, MUSCLES, EXERCISES, EX, EX_ID, FACTS, STEPS, TRAIN, ACT_K, actOf, protein, ofFood, e1rm, loadOf, volume, restOf, nextTarget, pickFact,
    LEVELS, PGOALS, PLACES, MINUTES, LIMITS, program };
  root.RtFit = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
