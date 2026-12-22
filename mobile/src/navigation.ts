export type RootStackParamList = {
  Login: undefined;
  Register: undefined;
  Tabs: undefined;
  BookRoom: { forGuest?: boolean } | undefined;
  BookingDetail: { id: string };
  StayDetail: { id: string };
  Inbox: undefined;
  WalkIn: { room: { id: string; code: string; capacity: number } };
};
