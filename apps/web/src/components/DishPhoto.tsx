"use client";

import { useState } from "react";
import { dishPhotoUrl } from "@/lib/dish-photo";

export function DishPhoto({ dishName, className }: { dishName: string; className: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`block shrink-0 overflow-hidden bg-brinjal-soft ${className}`}>
      {!failed && (
        <img
          src={dishPhotoUrl(dishName)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      )}
    </span>
  );
}
