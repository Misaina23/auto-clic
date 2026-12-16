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

## Initialiser le super-administrateur

Avant le premier déploiement, configure `ADMIN_BOOTSTRAP_KEY` dans les variables
secrètes du service backend (32 caractères minimum). Configure également deux valeurs
aléatoires distinctes de 32 caractères minimum pour `JWT_SECRET` et
`JWT_REFRESH_SECRET` ; le backend refusera de démarrer en production si elles sont
absentes, trop courtes ou identiques. Au premier lancement sur le web
ou Expo Go, le formulaire de bootstrap demande cette clé, l'adresse e-mail et le mot
de passe choisis. Le compte est créé comme super-administrateur, ou un compte existant
à cette adresse est promu après vérification de son mot de passe. Le formulaire ne
s'affiche qu'avant la création du premier admin. Supprime `ADMIN_BOOTSTRAP_KEY` du
service après la création.

La vérification par e-mail est désactivée par défaut ; l'approbation des nouveaux
comptes par un administrateur reste requise. Pour réactiver la vérification d'e-mail,
définis `ENABLE_EMAIL_VERIFICATION=true` dans l'environnement du backend et configure
`APP_URL` avec l'URL HTTPS publique (ou utilise `RENDER_EXTERNAL_URL` sur Render).
