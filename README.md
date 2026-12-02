# Blac_Kaleta

Site portfolio & boutique pour l'artiste Blac_Kaleta.

## Stack

- **Frontend/Backend** : Next.js 16 (App Router)
- **Base de données** : Supabase (Postgres)
- **Déploiement** : Vercel
- **Langue** : français partout (site public + dashboard admin)

## Démarrage

```bash
npm install
npm run dev
```

Ouvrir [http://localhost:3000](http://localhost:3000).

## Variables d'environnement

Copier `.env.example` vers `.env.local` et renseigner les valeurs depuis le
dashboard Supabase (Project Settings → API) :

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

Ces mêmes variables doivent être ajoutées dans Vercel (Project Settings →
Environment Variables) avant le déploiement.

## Vérifier la connexion Supabase

Une route de contrôle est disponible : [http://localhost:3000/api/health](http://localhost:3000/api/health).

Elle doit répondre `{"ok":true,"status":200,...}`. Si elle répond `ok:false`,
vérifier les variables d'environnement et que le projet Supabase est bien
actif (non mis en pause).

## Structure

```
src/
  app/            routes (App Router)
    api/health/   contrôle de connexion Supabase
  lib/
    supabase/
      client.ts   client Supabase côté navigateur
      server.ts   client Supabase côté serveur (Server Components, Route Handlers)
```

## Stockage des fichiers : Firebase Storage

Les photos, vidéos et PDF peuvent être hébergés sur **Firebase Storage**
(5 Go de stockage et 100 Go de téléchargement gratuits par mois sur le plan
Blaze, contre 1 Go / 10 Go sur l'offre gratuite Supabase). La base de
données reste sur Supabase.

Tout passe par `src/lib/storage` :

- `storageFrom(supabase, "products")` remplace `supabase.storage.from("products")`
  côté serveur (mêmes méthodes, mêmes réponses) ;
- `uploadToStorage(...)` envoie un fichier depuis le navigateur ;
- sans les variables ci-dessous, rien ne change : Supabase Storage reste utilisé.

Chaque ancien bucket Supabase devient un dossier du bucket Firebase
(`products/…`, `media/…`, `pages/…`, `artwork-originals/…`) : les chemins
enregistrés en base restent identiques.

### Activer Firebase

1. Projet Firebase sur le plan **Blaze**, Storage créé en **us-central1**
   (seules régions avec quota gratuit : us-central1, us-east1, us-west1).
2. Dans Vercel → Settings → Environment Variables, ajouter :
   - `FIREBASE_STORAGE_BUCKET` : nom affiché en haut de la page Storage,
     sans `gs://` (ex. `mon-projet.firebasestorage.app`) ;
   - `FIREBASE_SERVICE_ACCOUNT` : tout le contenu du fichier JSON obtenu via
     Firebase → Paramètres du projet → Comptes de service → Générer une
     nouvelle clé privée.
3. Redéployer, puis dans **Admin → Médiathèque → Migrer les fichiers vers
   Firebase**, lancer les 3 étapes dans l'ordre :
   1. *Préparer Firebase* : installe les règles d'accès et autorise les envois ;
   2. *Copier les fichiers* : copie tout depuis Supabase (relançable) ;
   3. *Basculer le site sur Firebase* : remplace les URL Supabase par les URL
      Firebase dans toute la base.

Les fichiers ne sont pas supprimés de Supabase.

Si l'étape 1 ne parvient pas à installer les règles, les coller à la main
dans Firebase → Storage → Règles :

```
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /products/{allPaths=**} { allow read: if true; }
    match /media/{allPaths=**} { allow read: if true; }
    match /pages/{allPaths=**} { allow read: if true; }
    match /{allPaths=**} { allow read, write: if false; }
  }
}
```
