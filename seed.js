// Sample content for How You Like Them Apples. Run `npm run seed` to wipe and reseed.
const bcrypt = require('bcryptjs');

const I = (group, ...items) => ({ group, items: items.map(([qty, unit, name]) => ({ qty, unit, name })) });
const S = (group, ...steps) => ({ group, steps });

const RECIPES = [
  {
    title: 'Brown Butter Apple Cider Donut Bread',
    description: 'Everything you love about a cider-mill donut, baked into a loaf with a crackly cinnamon-sugar lid.',
    category: 'breads-cakes', extra: 'breakfast', tags: 'cider, brown butter, cinnamon, fall',
    best_apple: 'Honeycrisp or Jonagold', difficulty: 2, serves: 10, prep: 25, cook: 55, premium: 0,
    ingredients: [
      I('Cider reduction', [2, 'cups', 'apple cider']),
      I('Batter', [0.5, 'cup', 'unsalted butter, browned and cooled'], [0.75, 'cup', 'brown sugar'], [2, 'large', 'eggs'], [0.5, 'cup', 'sour cream'],
        [2, 'cups', 'all-purpose flour'], [2, 'tsp', 'baking powder'], [1.5, 'tsp', 'cinnamon'], [0.25, 'tsp', 'nutmeg'], [0.5, 'tsp', 'salt'],
        [1, 'medium', 'apple, peeled and finely diced']),
      I('Topping', [3, 'tbsp', 'melted butter'], [0.33, 'cup', 'granulated sugar'], [1, 'tsp', 'cinnamon'])],
    steps: [
      S('Bread', 'Simmer the cider in a wide pan until it reduces to about ½ cup, 15 to 20 minutes. Let it cool.',
        'Heat the oven to 350°F and line a 9x5 loaf pan with parchment.',
        'Whisk the browned butter, brown sugar, eggs, sour cream and cooled cider until smooth.',
        'Stir in the flour, baking powder, spices and salt until just combined, then fold in the diced apple.',
        'Bake 50 to 55 minutes, until a skewer comes out with a few moist crumbs.'),
      S('Finish', 'While the loaf is still warm, brush the top with melted butter and shower it with cinnamon sugar. Cool 20 minutes before slicing.'),
    ],
    notes: 'Reducing the cider is the whole trick. Skip it and the bread tastes like plain spice cake.',
  },
  {
    title: 'Skillet Dutch Baby with Caramelized Apples',
    description: 'A puffy, custardy pancake that climbs the sides of the pan, topped with buttery skillet apples.',
    category: 'breakfast', tags: 'pancake, cast iron, brunch',
    best_apple: 'Pink Lady or Braeburn', difficulty: 1, serves: 3, prep: 10, cook: 25, premium: 0,
    ingredients: [
      I('Apples', [2, 'medium', 'apples, cored and sliced'], [2, 'tbsp', 'butter'], [2, 'tbsp', 'brown sugar'], [0.5, 'tsp', 'cinnamon']),
      I('Batter', [3, 'large', 'eggs'], [0.75, 'cup', 'milk'], [0.75, 'cup', 'flour'], [1, 'tbsp', 'sugar'], [0.25, 'tsp', 'salt'], [2, 'tbsp', 'butter'])],
    steps: [
      S('', 'Put a 10-inch cast iron skillet in the oven and heat to 425°F.',
        'Blend the eggs, milk, flour, sugar and salt until smooth. Rest the batter while the pan heats.',
        'In a second pan, cook the apples with butter, brown sugar and cinnamon until soft and glossy, about 8 minutes.',
        'Melt 2 tbsp butter in the hot skillet, pour in the batter, and bake 18 to 20 minutes until puffed and deep golden.',
        'Spoon the apples into the center and serve right away, before it settles.'),
    ],
  },
  {
    title: 'Mile-High Double Crust Apple Pie',
    description: 'A tall, sliceable pie with a flaky all-butter crust and apples that hold their shape.',
    category: 'pies-tarts', tags: 'pie, holiday, all-butter crust',
    best_apple: 'Mix Granny Smith with Honeycrisp', difficulty: 3, serves: 8, prep: 60, cook: 75, premium: 1,
    ingredients: [
      I('Crust', [2.5, 'cups', 'flour'], [1, 'tsp', 'salt'], [1, 'tbsp', 'sugar'], [1, 'cup', 'cold butter, cubed'], [8, 'tbsp', 'ice water']),
      I('Filling', [3.5, 'lbs', 'apples, peeled and sliced ¼ inch'], [0.66, 'cup', 'sugar'], [3, 'tbsp', 'cornstarch'], [1, 'tbsp', 'lemon juice'],
        [1.5, 'tsp', 'cinnamon'], [0.25, 'tsp', 'allspice'], [0.25, 'tsp', 'salt']),
      I('Finish', [1, 'large', 'egg, beaten'], [1, 'tbsp', 'coarse sugar'])],
    steps: [
      S('Crust', 'Pulse the flour, salt and sugar. Add butter and pulse until pea-sized pieces remain.',
        'Drizzle in ice water a tablespoon at a time until the dough holds when squeezed. Split into two disks and chill 1 hour.'),
      S('Filling', 'Toss the apples with the sugar, spices, salt and lemon. Let them sit 30 minutes, then drain and reduce the juices in a small pan to a syrup.',
        'Stir the syrup and cornstarch back into the apples.'),
      S('Bake', 'Roll out the bottom crust, pile in the apples, and top with the second crust. Crimp, vent, brush with egg and sprinkle with sugar.',
        'Bake at 425°F for 20 minutes, then 375°F for 50 to 55 minutes, until the juices bubble through the vents.',
        'Cool at least 4 hours so the filling sets.'),
    ],
    notes: 'Reducing the drained juices is what keeps the pie from shrinking into a gap under the top crust.',
  },
  {
    title: 'Salted Caramel Apple Crumble Bars',
    description: 'Shortbread base, jammy apple middle, oat crumble on top and a ribbon of salted caramel.',
    category: 'cookies-bars', extra: 'crisps-crumbles', tags: 'caramel, oats, bake sale',
    best_apple: 'Granny Smith', difficulty: 2, serves: 16, prep: 30, cook: 45, premium: 0,
    ingredients: [
      I('Base and crumble', [2, 'cups', 'flour'], [1, 'cup', 'rolled oats'], [0.75, 'cup', 'brown sugar'], [1, 'cup', 'butter, melted'], [0.5, 'tsp', 'salt']),
      I('Filling', [3, 'medium', 'apples, diced small'], [2, 'tbsp', 'sugar'], [1, 'tsp', 'cinnamon'], [1, 'tbsp', 'flour']),
      I('Drizzle', [0.5, 'cup', 'salted caramel sauce'])],
    steps: [
      S('', 'Heat the oven to 350°F and line a 9x9 pan.',
        'Mix the base ingredients into a crumbly dough. Press two thirds into the pan and bake 15 minutes.',
        'Toss the apples with sugar, cinnamon and flour and spread over the hot base.',
        'Scatter the remaining crumble on top and bake 30 minutes more.',
        'Drizzle with caramel, cool completely, then cut into squares.'),
    ],
  },
  {
    title: 'Old-School Candy Apples',
    description: 'Glassy, cherry-red candy shells that crack like stained glass.',
    category: 'caramel-candy', tags: 'candy, halloween, gluten free',
    best_apple: 'Small, cold Granny Smith or Gala', difficulty: 2, serves: 8, prep: 15, cook: 25, premium: 0,
    ingredients: [
      I('', [8, 'small', 'apples, washed in hot water and dried'], [2, 'cups', 'sugar'], [0.5, 'cup', 'light corn syrup'], [0.75, 'cup', 'water'],
        [1, 'tsp', 'red gel food coloring'], [8, '', 'sturdy sticks'])],
    steps: [
      S('', 'Rinse the apples in hot water to remove the wax, dry well and push in the sticks. Line a sheet with greased parchment.',
        'Boil the sugar, corn syrup and water without stirring until it reaches 300°F (hard crack).',
        'Off the heat, swirl in the coloring.',
        'Tilt the pan, dip and twist each apple, let the excess drip, and set on the sheet. Work fast.'),
    ],
    notes: 'Waxy apples make the candy slide off. Don’t skip the hot-water rinse.',
  },
  {
    title: 'Roast Pork Chops with Apples and Shallots',
    description: 'A one-pan weeknight dinner with seared chops, soft roasted apples and a mustardy cider pan sauce.',
    category: 'savory', tags: 'dinner, one pan, pork, gluten free',
    best_apple: 'Braeburn or Fuji', difficulty: 2, serves: 4, prep: 15, cook: 30, premium: 1,
    ingredients: [
      I('', [4, '', 'bone-in pork chops, 1 inch thick'], [2, 'medium', 'apples, cut into wedges'], [4, '', 'shallots, halved'], [2, 'tbsp', 'olive oil'],
        [4, 'sprigs', 'thyme'], [0.75, 'cup', 'hard or sweet cider'], [1, 'tbsp', 'whole grain mustard'], [2, 'tbsp', 'butter'])],
    steps: [
      S('', 'Heat the oven to 400°F. Salt the chops generously.',
        'Sear the chops in oil in an ovenproof skillet, 3 minutes per side, then set aside.',
        'Add apples, shallots and thyme to the pan and cook until browned on the edges.',
        'Nestle the chops back in and roast 10 to 12 minutes until they reach 140°F.',
        'Move everything to a platter. Boil the cider and mustard in the pan until syrupy, whisk in butter, and pour over.'),
    ],
  },
  {
    title: 'Slow Cooker Apple Butter',
    description: 'Dark, spoonable and barely sweet. The slow cooker does almost all the work.',
    category: 'butters-sauces', extra: 'preserving', tags: 'spread, slow cooker, vegan, gluten free',
    best_apple: 'Any mix of soft, sweet apples', difficulty: 1, serves: 24, prep: 20, cook: 600, premium: 0,
    ingredients: [
      I('', [5, 'lbs', 'apples, cored and quartered (no need to peel)'], [0.75, 'cup', 'brown sugar'], [1, 'tbsp', 'cinnamon'], [0.5, 'tsp', 'cloves'],
        [0.25, 'tsp', 'salt'], [1, 'tbsp', 'vanilla'], [1, 'tbsp', 'cider vinegar'])],
    steps: [
      S('', 'Pile everything except vanilla and vinegar into the slow cooker and cook on low for 8 hours.',
        'Blend smooth with an immersion blender.',
        'Cook uncovered on low another 2 hours, stirring now and then, until thick enough to mound on a spoon.',
        'Stir in vanilla and vinegar. Store in jars in the fridge for 3 weeks, or can it.'),
    ],
  },
  {
    title: 'Hot Mulled Cider for a Crowd',
    description: 'A big pot of spiced cider that makes the whole house smell like an orchard store.',
    category: 'drinks', tags: 'cider, party, vegan, gluten free',
    best_apple: 'Fresh unfiltered cider', difficulty: 1, serves: 12, prep: 5, cook: 30, premium: 0,
    ingredients: [
      I('', [1, 'gallon', 'unfiltered apple cider'], [1, '', 'orange, sliced'], [4, '', 'cinnamon sticks'], [1, 'tsp', 'whole cloves'], [4, '', 'star anise'],
        [1, 'inch', 'fresh ginger, sliced'], [2, 'tbsp', 'maple syrup'])],
    steps: [
      S('', 'Combine everything in a large pot.',
        'Bring just to a simmer, then hold on the lowest heat for 30 minutes. Don’t let it boil.',
        'Ladle into mugs through a strainer. Keep it warm in a slow cooker for parties.'),
    ],
  },
  {
    title: 'Apple Pie Frozen Yogurt Bark',
    description: 'Tangy yogurt, cinnamon apples and crunchy granola, frozen and snapped into shards.',
    category: 'frozen', extra: 'no-bake', tags: 'kid friendly, healthy, gluten free',
    best_apple: 'Gala', difficulty: 1, serves: 6, prep: 15, cook: 0, premium: 0,
    ingredients: [
      I('', [2, 'cups', 'Greek yogurt'], [3, 'tbsp', 'honey'], [1, 'medium', 'apple, finely diced'], [0.5, 'tsp', 'cinnamon'], [0.33, 'cup', 'granola'])],
    steps: [
      S('', 'Line a sheet pan with parchment.',
        'Stir the yogurt and honey together and spread about ½ inch thick.',
        'Toss the apple with cinnamon and scatter it over with the granola.',
        'Freeze 3 hours, then break into pieces. Keep frozen.'),
    ],
  },
  {
    title: 'Apple Nachos',
    description: 'Thin apple slices piled high with peanut butter drizzle, chocolate and toasted coconut.',
    category: 'snacks', extra: 'no-bake', tags: 'kid friendly, peanut butter, quick',
    best_apple: 'Honeycrisp', difficulty: 1, serves: 2, prep: 10, cook: 0, premium: 0,
    ingredients: [
      I('', [2, 'large', 'apples, thinly sliced'], [1, 'tsp', 'lemon juice'], [3, 'tbsp', 'peanut butter, warmed'], [2, 'tbsp', 'mini chocolate chips'],
        [2, 'tbsp', 'toasted coconut'], [1, 'tbsp', 'chopped peanuts'])],
    steps: [
      S('', 'Toss the slices with lemon juice so they stay bright.',
        'Fan them on a plate, drizzle with warm peanut butter, and scatter on the toppings. Eat immediately.'),
    ],
  },
  {
    title: 'Brown Sugar Apple Cobbler',
    description: 'Juicy baked apples under fluffy buttermilk biscuits with crunchy sugar tops.',
    category: 'crisps-crumbles', tags: 'biscuits, buttermilk, comfort',
    best_apple: 'Jonagold or Golden Delicious', difficulty: 2, serves: 8, prep: 25, cook: 45, premium: 1,
    ingredients: [
      I('Filling', [3, 'lbs', 'apples, sliced'], [0.5, 'cup', 'brown sugar'], [2, 'tbsp', 'cornstarch'], [1, 'tsp', 'cinnamon'], [1, 'tbsp', 'lemon juice']),
      I('Biscuits', [1.5, 'cups', 'flour'], [3, 'tbsp', 'sugar'], [2, 'tsp', 'baking powder'], [0.5, 'tsp', 'salt'], [6, 'tbsp', 'cold butter'], [0.66, 'cup', 'buttermilk'])],
    steps: [
      S('Filling', 'Heat the oven to 375°F. Toss the filling ingredients in a 9x13 dish and bake 15 minutes to get the juices going.'),
      S('Biscuits', 'Cut the butter into the dry ingredients, then stir in buttermilk until just shaggy.',
        'Drop spoonfuls over the hot apples, sprinkle with sugar, and bake 30 minutes until golden.'),
    ],
  },
  {
    title: 'Overnight Apple Cinnamon Oats',
    description: 'Stir it together before bed and breakfast is waiting in the fridge.',
    category: 'breakfast', extra: 'no-bake', tags: 'meal prep, healthy, vegan',
    best_apple: 'Fuji', difficulty: 1, serves: 2, prep: 5, cook: 0, premium: 0,
    ingredients: [
      I('', [1, 'cup', 'rolled oats'], [1, 'cup', 'oat milk'], [1, 'tbsp', 'chia seeds'], [1, 'tbsp', 'maple syrup'], [0.5, 'tsp', 'cinnamon'],
        [1, 'medium', 'apple, grated'], [2, 'tbsp', 'chopped walnuts'])],
    steps: [
      S('', 'Stir everything except the walnuts together in two jars.', 'Refrigerate overnight. Top with walnuts in the morning.'),
    ],
  },
  {
    title: 'Quick Pickled Apple Slaw',
    description: 'A crunchy, tangy slaw for tacos, pulled pork or anything that needs a bright bite.',
    category: 'preserving', extra: 'savory', tags: 'pickle, side, vegan, gluten free',
    best_apple: 'Granny Smith', difficulty: 1, serves: 6, prep: 15, cook: 5, premium: 0,
    ingredients: [
      I('Brine', [0.75, 'cup', 'cider vinegar'], [0.5, 'cup', 'water'], [2, 'tbsp', 'sugar'], [1, 'tsp', 'salt'], [0.5, 'tsp', 'mustard seed']),
      I('Slaw', [2, 'medium', 'tart apples, matchsticks'], [2, 'cups', 'shredded red cabbage'], [0.5, '', 'red onion, sliced thin'], [0.25, 'cup', 'cilantro'])],
    steps: [
      S('', 'Bring the brine to a boil and stir until the sugar dissolves.',
        'Pour over the apples, cabbage and onion in a bowl. Rest 30 minutes, then drain and toss with cilantro.'),
    ],
  },
  {
    title: 'Caramel Apple Upside-Down Cake',
    description: 'Fanned apples baked in a buttery caramel under a tender vanilla cake, flipped to shine.',
    category: 'breads-cakes', tags: 'cake, caramel, showstopper',
    best_apple: 'Pink Lady', difficulty: 2, serves: 10, prep: 30, cook: 45, premium: 1,
    ingredients: [
      I('Caramel layer', [4, 'tbsp', 'butter'], [0.66, 'cup', 'brown sugar'], [2, 'medium', 'apples, thinly sliced']),
      I('Cake', [1.5, 'cups', 'flour'], [1.5, 'tsp', 'baking powder'], [0.25, 'tsp', 'salt'], [0.5, 'cup', 'butter, softened'], [0.75, 'cup', 'sugar'],
        [2, 'large', 'eggs'], [2, 'tsp', 'vanilla'], [0.5, 'cup', 'milk'])],
    steps: [
      S('Caramel', 'Melt the butter and brown sugar in a 10-inch pan, then arrange apple slices in overlapping rings.'),
      S('Cake', 'Cream butter and sugar until fluffy, beat in eggs and vanilla, then alternate dry ingredients and milk.',
        'Spread over the apples and bake at 350°F for 40 to 45 minutes.',
        'Cool 10 minutes, run a knife around the edge, and flip onto a plate.'),
    ],
  },
];

const POSTS = [
  {
    title: 'Which Apple for Which Job? A No-Nonsense Field Guide', category: 'varieties',
    excerpt: 'Tart for pies, crisp for snacking, soft for sauce. Here’s how to pick the right apple every time.',
    body: `Walk into any orchard store in October and you’ll face a wall of bins with names like poetry. Some of those apples will turn to mush in a pie. Some will stay crunchy for days in a lunchbox. A little knowledge saves a lot of disappointment.

## Firm and tart: the baking crew
Granny Smith, Braeburn and Northern Spy keep their shape in the oven and bring enough acid to stand up to sugar and spice. If a recipe bakes for longer than 40 minutes, start here.

## Sweet and crisp: the snackers
Honeycrisp, Fuji, Gala and Cosmic Crisp are built for eating out of hand. They also work raw in slaws and salads, where crunch matters most.

## Soft and fragrant: the saucers
McIntosh and Cortland collapse quickly when heated. That’s a flaw in a pie and a gift in applesauce or apple butter.

## The secret: mix them
Our best pies use two or three varieties. A firm apple for structure plus a softer one that melts into the gaps gives you a filling that slices clean and tastes like more than one note.`,
  },
  {
    title: 'How to Keep Cut Apples From Browning', category: 'kitchen-tests',
    excerpt: 'Lemon is fine, but salt water is better. We tested five methods so your lunchbox slices stay bright.',
    body: `Cut apples brown because an enzyme reacts with oxygen. You can’t stop the air, but you can slow the enzyme down.

## What we tried
Plain slices, lemon juice, a honey-water soak, a light salt-water soak, and a soda soak. Each sat on the counter for six hours.

## The winner
A five-minute soak in ½ teaspoon of salt per cup of cold water, followed by a quick rinse. The slices stayed bright and didn’t taste salty after rinsing.

## Runner-up
Lemon juice works well but adds a sour edge. Great for slaw, less great for a kid’s snack.`,
  },
  {
    title: 'A Weekend at the Cider Mill', category: 'orchard-trips',
    excerpt: 'Press days, wooden racks and the smell of a thousand bruised apples. A love letter to fall’s best field trip.',
    body: `There’s a particular sound a cider press makes when the racks are stacked and the screw comes down. It’s a creak, then a rush, and suddenly there’s a river of amber juice.

## Why cider tastes different at the mill
Mills press blends of whatever is ripe that week, including “ugly” apples that never make it to the grocery store. Those blends change every week, which is why no two jugs taste quite the same.

## Bring home more than a jug
Buy an extra gallon and reduce it for baking. Two cups of cider simmered down to half a cup is the secret behind our cider donut bread.`,
  },
];

const FAVES = [
  { kind: 'tool', title: 'Crank apple peeler-corer', blurb: 'Peels, cores and spirals an apple in about five seconds. It turns pie day into a party trick.' },
  { kind: 'tool', title: '10-inch cast iron skillet', blurb: 'For Dutch babies, upside-down cakes and pork chops. It only gets better with age.' },
  { kind: 'tool', title: 'Instant-read thermometer', blurb: 'Candy apples need 300°F exactly. Guessing is how you get sticky, sad candy.' },
  { kind: 'pantry', title: 'Boiled cider', blurb: 'Concentrated cider syrup. A spoonful makes any apple recipe taste more like apple.' },
  { kind: 'pantry', title: 'Vietnamese cinnamon', blurb: 'Warmer and spicier than the usual stuff. Use a little less than the recipe says.' },
  { kind: 'read', title: 'Your local orchard’s variety list', blurb: 'Most orchards post what’s ripe each week. Bookmark yours and plan your bakes around it.' },
];

async function seed({ reset = false } = {}) {
  const { run, get } = require('./db');
  if (reset) {
    await run('DELETE FROM ratings'); await run('DELETE FROM favorites'); await run('DELETE FROM recipes');
    await run('DELETE FROM posts'); await run('DELETE FROM faves'); await run('DELETE FROM scores');
  }
  // Site admin account. Set ADMIN_PASSWORD; locally a random one is printed once if you don't.
  let admin = await get('SELECT id FROM users WHERE lower(username) = lower(?)', 'OrchardKeeper');
  if (!admin) {
    const prod = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
    if (process.env.ADMIN_PASSWORD || !prod) {
      const pw = process.env.ADMIN_PASSWORD || require('crypto').randomBytes(9).toString('base64url');
      admin = await get(`INSERT INTO users (email, username, password_hash, is_admin, role, bio) VALUES (?, ?, ?, 1, 'admin', ?)
        ON CONFLICT DO NOTHING RETURNING id`,
        (process.env.ADMIN_EMAIL || 'admin@example.com').toLowerCase(), 'OrchardKeeper', bcrypt.hashSync(pw, 10), 'Head picker. Professional apple pusher.');
      if (!process.env.ADMIN_PASSWORD) console.log(`\n  Admin login → username: OrchardKeeper  password: ${pw}\n  (set ADMIN_PASSWORD to choose your own)\n`);
    } else console.warn('ADMIN_PASSWORD is not set, so no admin account was created.');
  }
  const adminId = admin ? admin.id : null;
  const now = Date.now();
  for (const [i, r] of RECIPES.entries()) {
    const slug = r.title.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    await run(`INSERT INTO recipes (slug, title, description, category, extra_categories, tags, best_apple, difficulty, serves,
      prep_min, cook_min, ingredients, steps, notes, premium, status, author_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?) ON CONFLICT (slug) DO NOTHING`,
      slug, r.title, r.description, r.category, r.extra || '', r.tags, r.best_apple, r.difficulty, r.serves, r.prep, r.cook,
      JSON.stringify(r.ingredients), JSON.stringify(r.steps), r.notes || '', r.premium, adminId, new Date(now - i * 2.5 * 86400000).toISOString());
  }
  for (const [i, p] of POSTS.entries()) {
    const slug = p.title.toLowerCase().replace(/['’?]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    await run('INSERT INTO posts (slug, title, excerpt, body, category, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (slug) DO NOTHING',
      slug, p.title, p.excerpt, p.body, p.category || '', new Date(now - (i * 6 + 1) * 86400000).toISOString());
  }
  for (const f of FAVES) await run('INSERT INTO faves (kind, title, blurb) VALUES (?, ?, ?) ON CONFLICT (title) DO NOTHING', f.kind, f.title, f.blurb);
  console.log(`Seeded ${RECIPES.length} recipes, ${POSTS.length} posts, ${FAVES.length} faves.`);
}

module.exports = { seed };
if (require.main === module) {
  require('./db').ready()
    .then(() => process.argv.includes('--reset') ? seed({ reset: true }) : null)
    .then(() => process.exit(0), e => { console.error(e); process.exit(1); });
}
