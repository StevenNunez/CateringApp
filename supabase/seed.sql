-- CateringApp · catálogo inicial (14 productos migrados desde Firebase, sin fotos) y menús de ejemplo.
-- Pegar en SQL Editor → Run, después de schema.sql. Solo carga lo que está vacío.
insert into public.products (name, description, price, stock, category, is_vegetarian, is_combo)
select * from (values
  ('Sandwich de Lomo Saltado', 'Un delicioso sándwich elaborado con jugosos trozos de lomo salteados al estilo peruano, mezclados con cebolla morada, pimientos y tomates frescos, salteados al wok con un toque de salsa de soya y especias. Todo esto se sirve caliente dentro de un pan ciabatta crujiente por fuera y suave por dentro, que absorbe los jugos y realza el sabor. Ideal para quienes buscan una fusión entre la intensidad del lomo saltado tradicional y la comodidad de un sándwich gourmet.', 6000, 72, 'Breakfast', false, false),
  ('Ensalada César Clásica', 'Crujiente lechuga romana fresca, crutones dorados al horno, queso parmesano de primera calidad y nuestro aderezo casero cremoso, preparado con el equilibrio perfecto de limón, ajo y un toque especial de anchoas.
Un clásico irresistible, ideal como entrada o plato principal.', 9000, 84, 'Lunch', true, false),
  ('Arroz Chaufa', 'Un clásico de la fusión peruano-china, nuestro Arroz Chaufa está elaborado con arroz graneado y dorado en wok, salteado a la perfección con huevo revuelto, cebollín fresco, jengibre y salsa de soja premium. Se acompaña de trozos jugosos de pollo marinado, tiernos trozos de carne o camarones, según tu preferencia.
Cada bocado es un equilibrio ideal entre textura, sabor y aroma, que despierta tus sentidos y te transporta a los sabores auténticos de la cocina Chifa.', 8000, 990, 'Lunch', false, false),
  ('Fetuccini a la Huancaína con Lomo Saltado', 'Deléitate con la fusión perfecta de la tradición peruana: cremosos fetuccini bañados en una irresistible salsa huancaína, hecha con ají amarillo, queso fresco y leche, coronados con jugosos y tiernos trozos de lomo saltado salteados al estilo tradicional con cebolla, tomate y salsa de soja.
Una explosión de sabores que combina la suavidad de la pasta con el carácter único de la gastronomía peruana.', 9000, 50, 'Lunch', false, false),
  ('Arroz con Pollo', 'Disfruta de un clásico de la cocina peruana, donde el arroz se cocina en un caldo sabroso y aromático con cilantro fresco, ají amarillo y verduras, logrando un color verde vibrante y un sabor inconfundible. Acompañado de tiernos trozos de pollo jugoso y perfectamente sazonado, este plato es una combinación perfecta de tradición y sabor casero.', 8000, 35, 'Lunch', false, false),
  ('Hamburguesa', 'Hamburguesa casera', 6000, 97, 'Dinner', false, false),
  ('cocacola', 'cocola en lata', 5000, 992, 'Dinner', false, false),
  ('Chicha Morada', 'Bebida tradicional peruana hecha a base de maíz morado, infusionada con especias como canela y clavo de olor, y endulzada naturalmente. Refrescante, dulce y ligeramente especiada, es la compañera perfecta para cualquier plato, aportando un sabor auténtico y único que te transporta directamente al corazón del Perú.', 3000, 35, 'Beverages', false, false),
  ('Papa a la Huancaína', 'Deliciosas papas sancochadas servidas con una cremosa salsa huancaína, elaborada con ají amarillo, queso fresco y leche, que aporta un sabor suave, ligeramente picante y lleno de tradición peruana. Un clásico irresistible como entrada o acompañamiento, perfecto para abrir el apetito.', 3000, 86, 'Lunch', false, false),
  ('Sándwich Chacarero', 'Un clásico chileno lleno de sabor y frescura: jugosa carne de vacuno a la plancha, acompañada de rodajas de tomate, porotos verdes frescos y un toque de ají verde, todo en un pan suave y crujiente. Ideal para quienes buscan una explosión de texturas y sabores tradicionales en cada bocado.', 6000, 94, 'Breakfast', false, false),
  ('Ceviche Peruano', 'Fresco y vibrante, nuestro ceviche peruano combina trozos de pescado blanco marinado en jugo de limón fresco, mezclado con cebolla morada, cilantro, ají y un toque de sal. Acompañado de camote dulce y choclo tierno, es un plato que captura la esencia del mar y la tradición peruana en cada bocado.', 15000, 995, 'Lunch', false, false),
  ('Caldo de Gallina', 'Sabor tradicional y reconfortante en cada cucharada. Nuestro caldo de gallina peruano se prepara con pollo de campo, fideos finos, huevo duro y hierbas frescas, creando un plato nutritivo y lleno de calidez ideal para cualquier ocasión. Perfecto para quienes buscan un toque casero y auténtico.', 8000, 99, 'Dinner', false, false),
  ('Pollo Crispy', 'Pollo crujiente', 8000, 50, 'Lunch', false, false),
  ('Pollo Crispy', 'Pollo Crispy', 6000, 98, 'Lunch', false, false)
) as v(name, description, price, stock, category, is_vegetarian, is_combo)
where not exists (select 1 from public.products);

-- Menús de ejemplo (generados desde src/mock/menus.json). Solo si no hay menús.
with new_menus as (
  insert into public.menus (name, service_type, description, min_people)
  select * from (values
  ('Desayuno Criollo', 'Breakfast', 'Sándwich de lomo saltado en pan ciabatta, acompañado de chicha morada.', 10),
  ('Desayuno Chileno', 'Breakfast', 'Sándwich chacarero recién hecho, acompañado de chicha morada.', 10),
  ('Almuerzo Peruano', 'Lunch', 'Papa a la huancaína de entrada, arroz con pollo de fondo y chicha morada.', 10),
  ('Almuerzo Fusión', 'Lunch', 'Ensalada César de entrada y arroz chaufa de fondo.', 10),
  ('Cena Tradicional', 'Dinner', 'Caldo de gallina de entrada y fetuccini a la huancaína con lomo saltado.', 10)
  ) as v(name, service_type, description, min_people)
  where not exists (select 1 from public.menus)
  returning id, name
)
insert into public.menu_items (menu_id, product_id, portions)
select nm.id, (select p.id from public.products p where p.name = v.product order by p.price, p.id limit 1), v.portions
from (values
  ('Desayuno Criollo', 'Sandwich de Lomo Saltado', 1),
  ('Desayuno Criollo', 'Chicha Morada', 1),
  ('Desayuno Chileno', 'Sándwich Chacarero', 1),
  ('Desayuno Chileno', 'Chicha Morada', 1),
  ('Almuerzo Peruano', 'Papa a la Huancaína', 1),
  ('Almuerzo Peruano', 'Arroz con Pollo', 1),
  ('Almuerzo Peruano', 'Chicha Morada', 1),
  ('Almuerzo Fusión', 'Ensalada César Clásica', 1),
  ('Almuerzo Fusión', 'Arroz Chaufa', 1),
  ('Cena Tradicional', 'Caldo de Gallina', 1),
  ('Cena Tradicional', 'Fetuccini a la Huancaína con Lomo Saltado', 1)
) as v(menu, product, portions)
join new_menus nm on nm.name = v.menu
where exists (select 1 from public.products p where p.name = v.product);

-- Servicio de garzones (categoría 'Service': no usa stock). El precio se cambia en Panel → Productos.
insert into public.products (name, description, price, stock, category, is_vegetarian, is_combo)
select 'Servicio de garzón',
       'Un garzón para servir, reponer y retirar durante el evento (hasta 5 horas). Sugerimos 1 cada 15 personas.',
       35000, 0, 'Service', false, false
where not exists (select 1 from public.products where category = 'Service');

-- Cómo se sirve: vajilla por persona ('Tableware', el cliente elige una) y
-- montaje por unidad ('Rental'). Sin stock. Precios de ejemplo: se cambian en
-- Panel → Productos.
-- returnable: se retira después del evento (aparece en "Retiros pendientes").
insert into public.products (name, description, price, stock, category, is_vegetarian, is_combo, returnable)
select v.name, v.description, v.price, 0, v.category, false, false, v.returnable
from (values
  ('Desechables', 'Plato, cubiertos, vaso y servilleta desechables para cada persona.', 1500, 'Tableware', false),
  ('Vajilla completa', 'Plato de loza, cubiertos metálicos, vaso de vidrio y servilleta de género para cada persona. La retiramos después del evento.', 3500, 'Tableware', true),
  ('Mantel', 'Mantel para una mesa de hasta 8 personas. Lo retiramos después del evento.', 4000, 'Rental', true)
) as v(name, description, price, category, returnable)
where not exists (select 1 from public.products where category in ('Tableware', 'Rental'));
