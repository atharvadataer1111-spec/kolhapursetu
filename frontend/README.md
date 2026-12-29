# Kolhapur Setu website

React 19, TypeScript, Vite and Tailwind CSS v4. English and Marathi.

```powershell
npm ci            # install the exact versions in package-lock.json
npm run dev       # starts the database and API if needed, then http://localhost:5173
npm run build     # type-check and production build into dist/
npm run lint      # oxlint
```

## Layout

```
src/app/          routes (each page except the home page loads on demand) and the error screen
src/components/   header, navigation, footer, shared UI
src/features/     one folder per module: auth, complaints, funds, ideas, jan-awaaz, representatives, ...
                  mayor/ = Mayor Command Centre (/mayor) and official workspace (/official), with their own layout
src/data/         verified KMC links and contacts, representatives, photo credits, demo content
src/i18n/         English and Marathi text (keep both files in step)
src/lib/          API client and error messages
public/assets/    logo, hero photo, representative photographs
```

- `/api` is proxied to the FastAPI backend on 127.0.0.1:8000 (`vite.config.ts`).
- Every photograph needs an entry in `src/data/photoCredits.ts` or the official-photo section of the credits page.
- The KMC logo is served unmodified, and the independence disclaimer stays with it.
