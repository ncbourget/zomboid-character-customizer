# Zomboid Character Customizer

Dress up a Project Zomboid survivor or zombie with any item in the game, pose them, and export for Blender as GLB, glTF or OBJ.

You need your own copy of the game (build 42). The models and textures are read from it and are not in this repo.

    npm install
    npm run extract
    npm run dev

`extract` looks for the Steam install. Set `PZ_MEDIA` to the game's `media` folder if yours is somewhere else, and run `npm run extract -- --icons` after a game update to redo the icons.

`npm run build` makes a static site in `dist`. `npm test` checks that nothing went missing after a game update, and also runs before every build. `npm run library` saves every model as its own GLB in `../decompiled`.

The models and textures belong to The Indie Stone. This is an unofficial fan project, non-commercial, under their terms: https://projectzomboid.com/blog/support/terms-conditions/
