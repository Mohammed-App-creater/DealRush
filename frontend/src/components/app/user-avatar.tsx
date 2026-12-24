import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

const SIZES = {
  xs: "size-6 text-[0.625rem]",
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-14 text-lg",
  xl: "size-20 text-2xl",
} as const;

export interface UserAvatarProps {
  user: { display_name: string; avatar_url?: string | null } | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}

/** Decorative by default: put the person's name next to it, or pass an aria-label through className's parent. */
export function UserAvatar({ user, size = "md", className }: UserAvatarProps) {
  return (
    <Avatar className={cn(SIZES[size], "shrink-0", className)}>
      {user?.avatar_url ? <AvatarImage src={user.avatar_url} alt="" referrerPolicy="no-referrer" /> : null}
      <AvatarFallback aria-hidden className="bg-secondary font-semibold text-secondary-foreground">
        {initials(user?.display_name)}
      </AvatarFallback>
    </Avatar>
  );
}
