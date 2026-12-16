# MISAINA Auto Like

Le dépôt contient deux applications :

- `backend/` : API Express, interface web d’administration et configuration Docker/Supabase.
- `mobile/` : application Android basée sur Expo et React Native.

Le serveur de développement intégré à la racine se lance avec `npm run dev`.
Pour lancer les projets séparément, utilise `npm run dev` dans `backend/` et
`npm start` dans `mobile/`.

## Initialiser la base de données

Configure `DATABASE_URL` dans `backend/.env` avec l'URL externe de la base Render,
puis lance `npm run db:migrate` depuis `backend/`. Le script applique
`backend/supabase/schema.sql` et vérifie que `public.users` est accessible.
Le fichier `.env` ne doit pas être ajouté au dépôt.
