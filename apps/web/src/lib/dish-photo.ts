const SIZE_SUFFIX = / \((?:Regular|Large|Combo|Special)\)$/;

export const baseDishName = (dishName: string): string => dishName.replace(SIZE_SUFFIX, "");

export const dishPhotoUrl = (dishName: string): string => {
  const slug = baseDishName(dishName)
    .toLowerCase()
    .replace(/[^a-z]+/g, "-")
    .replace(/^-|-$/g, "");
  return `/food/${slug}.webp`;
};
