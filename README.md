# Zomboid Character Customizer

Dress up a Project Zomboid survivor or zombie with any item in the game, pose them, and export for Blender as GLB, glTF or OBJ.

https://ncbourget.github.io/zomboid-character-customizer/

Whole character exports come with `add_ik.py`. Run it in Blender after importing the character to get IK handles for the hands, feet, elbows and knees.

To run it yourself:

    npm install
    npm run dev

The game files in `public/data` come from build 42. To redo them after a game update, run `npm run extract` with your own copy of the game. It looks for the Steam install. Set `PZ_MEDIA` to the game's `media` folder if yours is somewhere else, and add `-- --icons` to redo the icons too.

`npm run build` makes a static site in `dist`. `npm test` checks that nothing went missing after a game update, and also runs before every build. `npm run library` saves every model as its own GLB in `../decompiled`.

The models and textures belong to The Indie Stone. This is an unofficial fan project, non-commercial, under their terms: https://projectzomboid.com/blog/support/terms-conditions/
